import { and, asc, count, eq, ilike, inArray, ne, or, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import {
  unwrapTransactionContext,
  type DrizzleDatabase,
} from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import { Course } from '../domain/course';
import type { CourseProps } from '../domain/course';
import type { SubjectProps } from '../domain/subject';
import type {
  AcademicCatalogAuditMetadata,
  CoursePage,
  CoursePageCriteria,
  CourseRepository,
} from './course-repository';
import { findPgUniqueViolation } from './pg-errors';
import {
  ACADEMIC_CATALOG_CONSTRAINTS,
  catalogAuditEvents,
  courses,
  subjects,
  type CourseRow,
  type SubjectRow,
} from './schema';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toSubjectProps(row: SubjectRow): SubjectProps {
  return {
    subjectId: row.subjectId,
    courseId: row.courseId,
    name: row.name,
    workloadHours: row.workloadHours,
    credits: row.credits,
    sortKey: row.sortKey,
    prerequisiteSubjectIds: [...row.prerequisiteSubjectIds],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toCourseProps(row: CourseRow, subjectRows: SubjectRow[]): CourseProps {
  return {
    courseId: row.courseId,
    name: row.name,
    description: row.description,
    minSubjectsPerTerm: row.minSubjectsPerTerm,
    minCreditsPerTerm: row.minCreditsPerTerm,
    subjects: subjectRows.map(toSubjectProps),
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleORMCourseRepository implements CourseRepository {
  private readonly generateEventId: () => string;

  constructor(
    private readonly db: DrizzleDatabase,
    deps: { generateEventId?: () => string } = {},
  ) {
    this.generateEventId = deps.generateEventId ?? (() => uuidv7());
  }

  async findById(courseId: string): Promise<Course | null> {
    if (!UUID_PATTERN.test(courseId)) return null;
    const [row] = await this.db
      .select()
      .from(courses)
      .where(eq(courses.courseId, courseId))
      .limit(1);
    if (!row) return null;

    const subjectRows = await this.db
      .select()
      .from(subjects)
      .where(eq(subjects.courseId, courseId))
      .orderBy(asc(subjects.sortKey), asc(subjects.subjectId));

    return Course.with(toCourseProps(row, subjectRows));
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<Course | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db
      .select()
      .from(courses)
      .where(eq(courses.idempotencyKey, idempotencyKey))
      .limit(1);
    if (!row) return null;

    const subjectRows = await this.db
      .select()
      .from(subjects)
      .where(eq(subjects.courseId, row.courseId))
      .orderBy(asc(subjects.sortKey), asc(subjects.subjectId));

    return Course.with(toCourseProps(row, subjectRows));
  }

  async findActiveByName(name: string, excludeCourseId?: string): Promise<Course | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;

    const filters: SQL[] = [
      eq(courses.status, 'ACTIVE'),
      ilike(courses.name, trimmed),
    ];
    if (excludeCourseId && UUID_PATTERN.test(excludeCourseId)) {
      filters.push(ne(courses.courseId, excludeCourseId));
    }

    const [row] = await this.db
      .select()
      .from(courses)
      .where(and(...filters))
      .limit(1);
    if (!row) return null;

    const subjectRows = await this.db
      .select()
      .from(subjects)
      .where(eq(subjects.courseId, row.courseId))
      .orderBy(asc(subjects.sortKey), asc(subjects.subjectId));

    return Course.with(toCourseProps(row, subjectRows));
  }

  async findPage(criteria: CoursePageCriteria): Promise<CoursePage> {
    const filters: SQL[] = [];
    if (criteria.status) {
      filters.push(eq(courses.status, criteria.status));
    }
    if (criteria.search) {
      const search = `%${criteria.search.trim()}%`;
      filters.push(or(ilike(courses.name, search), ilike(courses.description, search))!);
    }
    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (criteria.page - 1) * criteria.limit;
    const [courseRows, countRows] = await Promise.all([
      this.db
        .select()
        .from(courses)
        .where(where)
        .orderBy(asc(courses.name), asc(courses.courseId))
        .limit(criteria.limit)
        .offset(offset),
      this.db
        .select({ total: count() })
        .from(courses)
        .where(where),
    ]);

    if (courseRows.length === 0) {
      return { items: [], total: countRows[0]?.total ?? 0 };
    }

    const courseIds = courseRows.map((row) => row.courseId);
    const subjectRows = await this.db
      .select()
      .from(subjects)
      .where(inArray(subjects.courseId, courseIds))
      .orderBy(asc(subjects.sortKey), asc(subjects.subjectId));
    const subjectsByCourse = new Map<string, SubjectRow[]>();
    for (const row of subjectRows) {
      const courseSubjects = subjectsByCourse.get(row.courseId) ?? [];
      courseSubjects.push(row);
      subjectsByCourse.set(row.courseId, courseSubjects);
    }

    return {
      items: courseRows.map((row) =>
        Course.with(toCourseProps(row, subjectsByCourse.get(row.courseId) ?? [])),
      ),
      total: countRows[0]?.total ?? 0,
    };
  }

  async create(
    course: Course,
    idempotencyKey: string,
    auditMetadata: AcademicCatalogAuditMetadata,
  ): Promise<Course> {
    if (auditMetadata.idempotencyKey !== idempotencyKey) {
      throw new Error('auditMetadata.idempotencyKey must match the creation idempotencyKey');
    }

    const snapshot = course.toSnapshot();

    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(courses).values({
          courseId: snapshot.courseId,
          name: snapshot.name,
          description: snapshot.description,
          totalWorkloadHours: course.totalWorkloadHours,
          minSubjectsPerTerm: snapshot.minSubjectsPerTerm ?? null,
          minCreditsPerTerm: snapshot.minCreditsPerTerm ?? null,
          status: snapshot.status,
          idempotencyKey,
          createdAt: snapshot.createdAt,
          updatedAt: snapshot.updatedAt,
        });

        for (const subj of snapshot.subjects) {
          await tx.insert(subjects).values({
            subjectId: subj.subjectId,
            courseId: subj.courseId,
            name: subj.name,
            workloadHours: subj.workloadHours,
            credits: subj.credits ?? null,
            sortKey: subj.sortKey,
            prerequisiteSubjectIds: subj.prerequisiteSubjectIds,
            createdAt: subj.createdAt,
            updatedAt: subj.updatedAt,
          });
        }

        await tx.insert(catalogAuditEvents).values(this.auditRow(auditMetadata));
      });

      return course;
    } catch (error) {
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;

      if (
        violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.coursesIdempotencyKey ||
        violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.coursesActiveName
      ) {
        const original = await this.findByIdempotencyKey(idempotencyKey);
        if (original) return original;
        if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.coursesActiveName) {
          throw AcademicCatalogDomainError.duplicateCourseName(snapshot.name);
        }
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

  async save(course: Course, auditMetadata?: AcademicCatalogAuditMetadata): Promise<void> {
    const snapshot = course.toSnapshot();

    try {
      await this.db.transaction(async (tx) => {
        const updated = await tx
          .update(courses)
          .set({
            name: snapshot.name,
            description: snapshot.description,
            totalWorkloadHours: course.totalWorkloadHours,
            minSubjectsPerTerm: snapshot.minSubjectsPerTerm ?? null,
            minCreditsPerTerm: snapshot.minCreditsPerTerm ?? null,
            status: snapshot.status,
            updatedAt: snapshot.updatedAt,
          })
          .where(eq(courses.courseId, snapshot.courseId))
          .returning({ courseId: courses.courseId });

        if (updated.length === 0) {
          throw AcademicCatalogDomainError.courseNotFound(snapshot.courseId);
        }

        const existingRows = await tx
          .select()
          .from(subjects)
          .where(eq(subjects.courseId, snapshot.courseId));

        const existingById = new Map(existingRows.map((row) => [row.subjectId, row]));
        const nextIds = new Set(snapshot.subjects.map((s) => s.subjectId));

        for (const row of existingRows) {
          if (!nextIds.has(row.subjectId)) {
            await tx.delete(subjects).where(eq(subjects.subjectId, row.subjectId));
          }
        }

        for (const subj of snapshot.subjects) {
          if (existingById.has(subj.subjectId)) {
            await tx
              .update(subjects)
              .set({
                name: subj.name,
                workloadHours: subj.workloadHours,
                credits: subj.credits ?? null,
                sortKey: subj.sortKey,
                prerequisiteSubjectIds: subj.prerequisiteSubjectIds,
                updatedAt: subj.updatedAt,
              })
              .where(eq(subjects.subjectId, subj.subjectId));
          } else {
            await tx.insert(subjects).values({
              subjectId: subj.subjectId,
              courseId: subj.courseId,
              name: subj.name,
              workloadHours: subj.workloadHours,
              credits: subj.credits ?? null,
              sortKey: subj.sortKey,
              prerequisiteSubjectIds: subj.prerequisiteSubjectIds,
              createdAt: subj.createdAt,
              updatedAt: subj.updatedAt,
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

      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.coursesActiveName) {
        throw AcademicCatalogDomainError.duplicateCourseName(snapshot.name);
      }
      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.subjectsCourseName) {
        const duplicate = snapshot.subjects.find((s) => s.name);
        throw AcademicCatalogDomainError.duplicateSubjectName(
          snapshot.courseId,
          duplicate?.name ?? snapshot.name,
        );
      }
      if (violation.constraint === ACADEMIC_CATALOG_CONSTRAINTS.auditIdempotencyKey && auditMetadata) {
        await this.assertReplayOrConflict(auditMetadata);
        return;
      }

      throw error;
    }
  }

  withTransaction(transaction: TransactionContext): CourseRepository {
    return new DrizzleORMCourseRepository(unwrapTransactionContext(transaction), {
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