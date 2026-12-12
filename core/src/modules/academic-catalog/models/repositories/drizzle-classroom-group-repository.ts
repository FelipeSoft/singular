import { and, asc, count, desc, eq, inArray, ne, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import {
  unwrapTransactionContext,
  type DrizzleDatabase,
} from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import {
  ClassroomGroup,
  doScheduleSlotsOverlap,
  type ClassroomGroupProps,
  type ClassroomSubjectOfferingProps,
} from '../domain/classroom-group';
import type {
  ClassroomGroupPage,
  ClassroomGroupPageCriteria,
  ClassroomGroupRepository,
} from './classroom-group-repository';
import type { AcademicCatalogAuditMetadata } from './course-repository';
import { findPgUniqueViolation } from './pg-errors';
import {
  ACADEMIC_CATALOG_CONSTRAINTS,
  catalogAuditEvents,
  classroomGroups,
  classroomSubjectOfferings,
  type ClassroomGroupRow,
  type ClassroomSubjectOfferingRow,
} from './schema';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toOfferingProps(row: ClassroomSubjectOfferingRow): ClassroomSubjectOfferingProps {
  return {
    subjectId: row.subjectId,
    teacherId: row.teacherId,
    scheduleSlot: row.scheduleSlot,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toClassroomGroupProps(
  row: ClassroomGroupRow,
  offeringRows: ClassroomSubjectOfferingRow[],
): ClassroomGroupProps {
  return {
    classroomGroupId: row.classroomGroupId,
    courseId: row.courseId,
    academicTerm: row.academicTerm,
    sortKey: row.sortKey,
    maxCapacity: row.maxCapacity,
    enrolledCount: row.enrolledCount,
    minSubjectsPerTerm: row.minSubjectsPerTerm,
    minCreditsPerTerm: row.minCreditsPerTerm,
    offerings: offeringRows.map(toOfferingProps),
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleORMClassroomGroupRepository implements ClassroomGroupRepository {
  private readonly generateEventId: () => string;

  constructor(
    private readonly db: DrizzleDatabase,
    deps: { generateEventId?: () => string } = {},
  ) {
    this.generateEventId = deps.generateEventId ?? (() => uuidv7());
  }

  async findById(classroomGroupId: string): Promise<ClassroomGroup | null> {
    if (!UUID_PATTERN.test(classroomGroupId)) return null;
    const [row] = await this.db
      .select()
      .from(classroomGroups)
      .where(eq(classroomGroups.classroomGroupId, classroomGroupId))
      .limit(1);
    if (!row) return null;

    const offeringRows = await this.db
      .select()
      .from(classroomSubjectOfferings)
      .where(eq(classroomSubjectOfferings.classroomGroupId, classroomGroupId))
      .orderBy(asc(classroomSubjectOfferings.subjectId));

    return ClassroomGroup.with(toClassroomGroupProps(row, offeringRows));
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<ClassroomGroup | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db
      .select()
      .from(classroomGroups)
      .where(eq(classroomGroups.idempotencyKey, idempotencyKey))
      .limit(1);
    if (!row) return null;

    const offeringRows = await this.db
      .select()
      .from(classroomSubjectOfferings)
      .where(eq(classroomSubjectOfferings.classroomGroupId, row.classroomGroupId))
      .orderBy(asc(classroomSubjectOfferings.subjectId));

    return ClassroomGroup.with(toClassroomGroupProps(row, offeringRows));
  }

  async findTeacherScheduleConflicts(
    teacherId: string,
    academicTerm: string,
    scheduleSlot: string,
    excludeClassroomGroupId?: string,
  ): Promise<ClassroomGroup[]> {
    if (!UUID_PATTERN.test(teacherId)) return [];

    const filters: SQL[] = [
      eq(classroomGroups.academicTerm, academicTerm.trim()),
      eq(classroomSubjectOfferings.teacherId, teacherId),
      // Turmas canceladas ou encerradas não ocupam mais o horário do professor.
      inArray(classroomGroups.status, ['OPEN', 'IN_PROGRESS']),
    ];
    if (excludeClassroomGroupId && UUID_PATTERN.test(excludeClassroomGroupId)) {
      filters.push(ne(classroomGroups.classroomGroupId, excludeClassroomGroupId));
    }

    const candidateRows = await this.db
      .select({
        group: classroomGroups,
        offering: classroomSubjectOfferings,
      })
      .from(classroomSubjectOfferings)
      .innerJoin(
        classroomGroups,
        eq(classroomSubjectOfferings.classroomGroupId, classroomGroups.classroomGroupId),
      )
      .where(and(...filters));

    const conflictingGroupIds = new Set<string>();
    for (const entry of candidateRows) {
      if (doScheduleSlotsOverlap(entry.offering.scheduleSlot, scheduleSlot)) {
        conflictingGroupIds.add(entry.group.classroomGroupId);
      }
    }

    if (conflictingGroupIds.size === 0) return [];

    const groupIds = Array.from(conflictingGroupIds);
    const [groups, allOfferings] = await Promise.all([
      this.db
        .select()
        .from(classroomGroups)
        .where(inArray(classroomGroups.classroomGroupId, groupIds)),
      this.db
        .select()
        .from(classroomSubjectOfferings)
        .where(inArray(classroomSubjectOfferings.classroomGroupId, groupIds)),
    ]);

    const offeringsByGroup = new Map<string, ClassroomSubjectOfferingRow[]>();
    for (const off of allOfferings) {
      const list = offeringsByGroup.get(off.classroomGroupId) ?? [];
      list.push(off);
      offeringsByGroup.set(off.classroomGroupId, list);
    }

    return groups.map((g) =>
      ClassroomGroup.with(
        toClassroomGroupProps(g, offeringsByGroup.get(g.classroomGroupId) ?? []),
      ),
    );
  }

  async findPage(criteria: ClassroomGroupPageCriteria): Promise<ClassroomGroupPage> {
    const filters: SQL[] = [];
    if (criteria.courseId && UUID_PATTERN.test(criteria.courseId)) {
      filters.push(eq(classroomGroups.courseId, criteria.courseId));
    }
    if (criteria.academicTerm) {
      filters.push(eq(classroomGroups.academicTerm, criteria.academicTerm.trim()));
    }
    if (criteria.status) {
      filters.push(eq(classroomGroups.status, criteria.status));
    }

    let matchingGroupIdsByTeacher: string[] | null = null;
    if (criteria.teacherId && UUID_PATTERN.test(criteria.teacherId)) {
      const rows = await this.db
        .select({ classroomGroupId: classroomSubjectOfferings.classroomGroupId })
        .from(classroomSubjectOfferings)
        .where(eq(classroomSubjectOfferings.teacherId, criteria.teacherId));
      matchingGroupIdsByTeacher = Array.from(new Set(rows.map((r) => r.classroomGroupId)));
      if (matchingGroupIdsByTeacher.length === 0) {
        return { items: [], total: 0 };
      }
      filters.push(inArray(classroomGroups.classroomGroupId, matchingGroupIdsByTeacher));
    }

    const where = filters.length > 0 ? and(...filters) : undefined;

    const [groupRows, [totals]] = await Promise.all([
      this.db
        .select()
        .from(classroomGroups)
        .where(where)
        .orderBy(desc(classroomGroups.createdAt), desc(classroomGroups.classroomGroupId))
        .limit(criteria.limit)
        .offset((criteria.page - 1) * criteria.limit),
      this.db.select({ total: count() }).from(classroomGroups).where(where),
    ]);

    if (groupRows.length === 0) {
      return { items: [], total: totals?.total ?? 0 };
    }

    const ids = groupRows.map((g) => g.classroomGroupId);
    const offeringRows = await this.db
      .select()
      .from(classroomSubjectOfferings)
      .where(inArray(classroomSubjectOfferings.classroomGroupId, ids))
      .orderBy(asc(classroomSubjectOfferings.subjectId));

    const offeringsByGroup = new Map<string, ClassroomSubjectOfferingRow[]>();
    for (const off of offeringRows) {
      const list = offeringsByGroup.get(off.classroomGroupId) ?? [];
      list.push(off);
      offeringsByGroup.set(off.classroomGroupId, list);
    }

    const items = groupRows.map((row) =>
      ClassroomGroup.with(
        toClassroomGroupProps(row, offeringsByGroup.get(row.classroomGroupId) ?? []),
      ),
    );

    return { items, total: totals?.total ?? 0 };
  }

  async create(
    classroomGroup: ClassroomGroup,
    idempotencyKey: string,
    auditMetadata: AcademicCatalogAuditMetadata,
  ): Promise<ClassroomGroup> {
    if (auditMetadata.idempotencyKey !== idempotencyKey) {
      throw new Error('auditMetadata.idempotencyKey must match the creation idempotencyKey');
    }

    const snapshot = classroomGroup.toSnapshot();
    const createdSnapshot = { ...snapshot, version: 1 };

    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(classroomGroups).values({
          classroomGroupId: snapshot.classroomGroupId,
          courseId: snapshot.courseId,
          academicTerm: snapshot.academicTerm,
          sortKey: snapshot.sortKey,
          maxCapacity: snapshot.maxCapacity,
          enrolledCount: snapshot.enrolledCount,
          minSubjectsPerTerm: snapshot.minSubjectsPerTerm ?? null,
          minCreditsPerTerm: snapshot.minCreditsPerTerm ?? null,
          status: snapshot.status,
          version: createdSnapshot.version,
          idempotencyKey,
          createdAt: snapshot.createdAt,
          updatedAt: snapshot.updatedAt,
        });

        for (const off of snapshot.offerings) {
          await tx.insert(classroomSubjectOfferings).values({
            classroomGroupId: snapshot.classroomGroupId,
            subjectId: off.subjectId,
            teacherId: off.teacherId,
            scheduleSlot: off.scheduleSlot,
            createdAt: off.createdAt,
            updatedAt: off.updatedAt,
          });
        }

        await tx.insert(catalogAuditEvents).values(this.auditRow(auditMetadata));
      });

      return ClassroomGroup.with(createdSnapshot);
    } catch (error) {
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;

      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.classroomGroupsIdempotencyKey) {
        const original = await this.findByIdempotencyKey(idempotencyKey);
        if (original) return original;
        throw error;
      }

      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.auditIdempotencyKey) {
        await this.assertReplayOrConflict(auditMetadata);
        const original = await this.findByIdempotencyKey(idempotencyKey);
        if (original) return original;
        throw AcademicCatalogDomainError.idempotencyKeyConflict(idempotencyKey);
      }

      throw error;
    }
  }

  async save(
    classroomGroup: ClassroomGroup,
    auditMetadata?: AcademicCatalogAuditMetadata,
  ): Promise<void> {
    const snapshot = classroomGroup.toSnapshot();

    try {
      await this.db.transaction(async (tx) => {
        const updated = await tx
          .update(classroomGroups)
          .set({
            academicTerm: snapshot.academicTerm,
            sortKey: snapshot.sortKey,
            maxCapacity: snapshot.maxCapacity,
            enrolledCount: snapshot.enrolledCount,
            minSubjectsPerTerm: snapshot.minSubjectsPerTerm ?? null,
            minCreditsPerTerm: snapshot.minCreditsPerTerm ?? null,
            status: snapshot.status,
            version: snapshot.version,
            updatedAt: snapshot.updatedAt,
          })
          .where(eq(classroomGroups.classroomGroupId, snapshot.classroomGroupId))
          .returning({ classroomGroupId: classroomGroups.classroomGroupId });

        if (updated.length === 0) {
          throw AcademicCatalogDomainError.classroomNotFound(snapshot.classroomGroupId);
        }

        const existingOfferings = await tx
          .select()
          .from(classroomSubjectOfferings)
          .where(eq(classroomSubjectOfferings.classroomGroupId, snapshot.classroomGroupId));

        const existingMap = new Map(existingOfferings.map((o) => [o.subjectId, o]));
        const nextSubjectIds = new Set(snapshot.offerings.map((o) => o.subjectId));

        for (const existing of existingOfferings) {
          if (!nextSubjectIds.has(existing.subjectId)) {
            await tx
              .delete(classroomSubjectOfferings)
              .where(
                and(
                  eq(classroomSubjectOfferings.classroomGroupId, snapshot.classroomGroupId),
                  eq(classroomSubjectOfferings.subjectId, existing.subjectId),
                ),
              );
          }
        }

        for (const off of snapshot.offerings) {
          if (existingMap.has(off.subjectId)) {
            await tx
              .update(classroomSubjectOfferings)
              .set({
                teacherId: off.teacherId,
                scheduleSlot: off.scheduleSlot,
                updatedAt: off.updatedAt,
              })
              .where(
                and(
                  eq(classroomSubjectOfferings.classroomGroupId, snapshot.classroomGroupId),
                  eq(classroomSubjectOfferings.subjectId, off.subjectId),
                ),
              );
          } else {
            await tx.insert(classroomSubjectOfferings).values({
              classroomGroupId: snapshot.classroomGroupId,
              subjectId: off.subjectId,
              teacherId: off.teacherId,
              scheduleSlot: off.scheduleSlot,
              createdAt: off.createdAt,
              updatedAt: off.updatedAt,
            });
          }
        }

        if (auditMetadata) {
          await tx.insert(catalogAuditEvents).values(this.auditRow(auditMetadata));
        }
      });
    } catch (error) {
      if (error instanceof AcademicCatalogDomainError) throw error;
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;

      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.classroomScheduleSlot) {
        const slot = snapshot.offerings.at(-1)?.scheduleSlot ?? '';
        throw AcademicCatalogDomainError.scheduleSlotConflict(snapshot.classroomGroupId, slot);
      }
      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.auditIdempotencyKey && auditMetadata) {
        await this.assertReplayOrConflict(auditMetadata);
        return;
      }

      throw error;
    }
  }

  async saveWithOptimisticLock(
    classroomGroup: ClassroomGroup,
    expectedVersion: number,
    auditMetadata?: AcademicCatalogAuditMetadata,
  ): Promise<ClassroomGroup> {
    const snapshot = classroomGroup.toSnapshot();
    const nextVersion = expectedVersion + 1;

    try {
      await this.db.transaction(async (tx) => {
        const updated = await tx
          .update(classroomGroups)
          .set({
            enrolledCount: snapshot.enrolledCount,
            version: nextVersion,
            updatedAt: snapshot.updatedAt,
          })
          .where(
            and(
              eq(classroomGroups.classroomGroupId, snapshot.classroomGroupId),
              eq(classroomGroups.version, expectedVersion),
            ),
          )
          .returning({ classroomGroupId: classroomGroups.classroomGroupId });

        if (updated.length === 0) {
          const [exists] = await tx
            .select({ classroomGroupId: classroomGroups.classroomGroupId })
            .from(classroomGroups)
            .where(eq(classroomGroups.classroomGroupId, snapshot.classroomGroupId))
            .limit(1);

          if (!exists) {
            throw AcademicCatalogDomainError.classroomNotFound(snapshot.classroomGroupId);
          }
          throw AcademicCatalogDomainError.optimisticLockConflict(snapshot.classroomGroupId);
        }

        if (auditMetadata) {
          await tx.insert(catalogAuditEvents).values(this.auditRow(auditMetadata));
        }
      });

      return ClassroomGroup.with({
        ...snapshot,
        version: nextVersion,
      });
    } catch (error) {
      if (error instanceof AcademicCatalogDomainError) throw error;
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;

      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.auditIdempotencyKey && auditMetadata) {
        await this.assertReplayOrConflict(auditMetadata);
        const current = await this.findById(snapshot.classroomGroupId);
        if (current) return current;
      }

      throw error;
    }
  }

  withTransaction(transaction: TransactionContext): ClassroomGroupRepository {
    return new DrizzleORMClassroomGroupRepository(unwrapTransactionContext(transaction), {
      generateEventId: this.generateEventId,
    });
  }

  private async assertReplayOrConflict(audit: AcademicCatalogAuditMetadata): Promise<void> {
    const [existing] = await this.db
      .select({
        aggregateType: catalogAuditEvents.aggregateType,
        aggregateId: catalogAuditEvents.aggregateId,
        eventType: catalogAuditEvents.eventType,
        details: catalogAuditEvents.details,
      })
      .from(catalogAuditEvents)
      .where(eq(catalogAuditEvents.idempotencyKey, audit.idempotencyKey))
      .limit(1);

    if (!existing) {
      throw AcademicCatalogDomainError.idempotencyKeyConflict(audit.idempotencyKey);
    }

    const sameIdentity =
      existing.aggregateType === audit.aggregateType &&
      existing.aggregateId === audit.aggregateId &&
      existing.eventType === audit.eventType;

    const sameDetails =
      JSON.stringify(existing.details ?? {}) === JSON.stringify(this.auditDetails(audit));

    if (sameIdentity && sameDetails) {
      return;
    }

    throw AcademicCatalogDomainError.idempotencyKeyConflict(audit.idempotencyKey);
  }

  private auditRow(audit: AcademicCatalogAuditMetadata) {
    return {
      eventId: this.generateEventId(),
      aggregateType: audit.aggregateType,
      aggregateId: audit.aggregateId,
      eventType: audit.eventType,
      details: this.auditDetails(audit),
      actorId: audit.actorId,
      correlationId: audit.correlationId,
      idempotencyKey: audit.idempotencyKey,
    };
  }

  private auditDetails(audit: AcademicCatalogAuditMetadata): Record<string, unknown> {
    return {
      ...(audit.details ?? {}),
      ...(audit.previousStatus !== undefined && { previousStatus: audit.previousStatus }),
      ...(audit.newStatus !== undefined && { newStatus: audit.newStatus }),
    };
  }
}