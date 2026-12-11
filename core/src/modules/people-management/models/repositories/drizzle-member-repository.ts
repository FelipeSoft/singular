import { and, count, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { unwrapTransactionContext, type DrizzleDatabase } from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { Member } from '../domain/member';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import type { MemberProps } from '../domain/member-props';
import { normalizeCpf } from '../domain/member';
import { normalizeEmail } from '../domain/member';
import type {
  MemberAuditEventType,
  MemberAuditMetadata,
  MemberPage,
  MemberPageCriteria,
  MemberRepository,
} from './member-repository';
import { findPgUniqueViolation } from './pg-errors';
import { memberAuditEvents, members, PEOPLE_CONSTRAINTS, type MemberRow } from './schema';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const escapeLike = (term: string): string => term.replace(/[\\%_]/g, (char) => `\\${char}`);

function toProps(row: MemberRow): MemberProps {
  return {
    memberId: row.memberId,
    userId: row.userId,
    fullName: row.fullName,
    cpf: row.cpf,
    cnpj: row.cnpj,
    phoneCountryCode: row.phoneCountryCode,
    phoneAreaCode: row.phoneAreaCode,
    phoneNumber: row.phoneNumber,
    email: row.email,
    addressStreet: row.addressStreet,
    addressNumber: row.addressNumber,
    addressComplement: row.addressComplement,
    addressNeighborhood: row.addressNeighborhood,
    addressCity: row.addressCity,
    addressState: row.addressState,
    addressZipCode: row.addressZipCode,
    addressCountry: row.addressCountry,
    status: row.status,
    memberAffiliationType: row.memberAffiliationType,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleORMMemberRepository implements MemberRepository {
  private readonly generateEventId: () => string;

  constructor(
    private readonly db: DrizzleDatabase,
    deps: { generateEventId?: () => string } = {},
  ) {
    this.generateEventId = deps.generateEventId ?? (() => uuidv7());
  }

  async findById(memberId: string): Promise<Member | null> {
    if (!UUID_PATTERN.test(memberId)) return null;
    const [row] = await this.db.select().from(members).where(eq(members.memberId, memberId)).limit(1);
    return row ? Member.with(toProps(row)) : null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<Member | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db.select().from(members).where(eq(members.idempotencyKey, idempotencyKey)).limit(1);
    return row ? Member.with(toProps(row)) : null;
  }

  async findByCpf(cpf: string): Promise<Member | null> {
    const normalized = normalizeCpf(cpf);
    const [row] = await this.db.select().from(members).where(eq(members.cpf, normalized)).limit(1);
    return row ? Member.with(toProps(row)) : null;
  }

  async findByEmail(email: string): Promise<Member | null> {
    const [row] = await this.db.select().from(members).where(eq(members.email, normalizeEmail(email))).limit(1);
    return row ? Member.with(toProps(row)) : null;
  }

  async findByUserId(userId: string): Promise<Member | null> {
    if (!UUID_PATTERN.test(userId)) return null;
    const [row] = await this.db.select().from(members).where(eq(members.userId, userId)).limit(1);
    return row ? Member.with(toProps(row)) : null;
  }

  async findLinkedUserIds(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0 || userIds.length > 100) throw new Error('userIds must contain from 1 to 100 IDs');
    const valid = [...new Set(userIds)].filter((id) => UUID_PATTERN.test(id));
    if (valid.length !== userIds.length) throw new Error('userIds must contain valid unique UUIDs');
    const rows = await this.db
      .select({ userId: members.userId })
      .from(members)
      .where(inArray(members.userId, valid));
    return rows.flatMap((row) => row.userId ? [row.userId] : []);
  }

  async findManyByIds(memberIds: string[]): Promise<Member[]> {
    if (memberIds.length === 0 || memberIds.length > 100) throw new Error('memberIds must contain from 1 to 100 IDs');
    const valid = [...new Set(memberIds)].filter((id) => UUID_PATTERN.test(id));
    if (valid.length !== memberIds.length) throw new Error('memberIds must contain valid UUIDs');
    if (valid.length === 0) return [];
    const rows = await this.db.select().from(members).where(inArray(members.memberId, valid));
    return rows.map((row) => Member.with(toProps(row)));
  }

  async findPage(criteria: MemberPageCriteria): Promise<MemberPage> {
    const filters: SQL[] = [];
    if (criteria.memberAffiliationType) filters.push(eq(members.memberAffiliationType, criteria.memberAffiliationType));
    if (criteria.status) filters.push(eq(members.status, criteria.status));
    if (criteria.memberIds && criteria.memberIds.length > 0) filters.push(inArray(members.memberId, criteria.memberIds));
    if (criteria.search) {
      const term = `%${escapeLike(criteria.search)}%`;
      filters.push(or(
        ilike(members.fullName, term),
        ilike(members.cpf, term),
        ilike(members.email, term),
      ) as SQL);
    }
    const where = filters.length > 0 ? and(...filters) : undefined;

    const [rows, [totals]] = await Promise.all([
      this.db.select({
        memberId: members.memberId,
        userId: members.userId,
        fullName: members.fullName,
        cpf: members.cpf,
        cnpj: members.cnpj,
        phoneCountryCode: members.phoneCountryCode,
        phoneAreaCode: members.phoneAreaCode,
        phoneNumber: members.phoneNumber,
        email: members.email,
        addressCity: members.addressCity,
        addressState: members.addressState,
        memberAffiliationType: members.memberAffiliationType,
        status: members.status,
        createdAt: members.createdAt,
        updatedAt: members.updatedAt,
      }).from(members).where(where)
        .orderBy(desc(members.createdAt), desc(members.memberId))
        .limit(criteria.limit)
        .offset((criteria.page - 1) * criteria.limit),
      this.db.select({ total: count() }).from(members).where(where),
    ]);
    return { items: rows, total: totals?.total ?? 0 };
  }

  async create(member: Member, idempotencyKey: string, auditMetadata: MemberAuditMetadata): Promise<Member> {
    if (auditMetadata.idempotencyKey !== idempotencyKey) throw new Error('auditMetadata.idempotencyKey must match the creation idempotencyKey');
    const snapshot = member.toSnapshot();
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(members).values({ ...snapshot, idempotencyKey });
        await tx.insert(memberAuditEvents).values(this.auditRow(snapshot.memberId, auditMetadata));
      });
      return member;
    } catch (error) {
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;
      if (violation.constraint === PEOPLE_CONSTRAINTS.membersIdempotencyKey ||
          violation.constraint === PEOPLE_CONSTRAINTS.membersCpf ||
          violation.constraint === PEOPLE_CONSTRAINTS.membersEmail ||
          violation.constraint === PEOPLE_CONSTRAINTS.membersUserId) {
        const original = await this.findByIdempotencyKey(idempotencyKey);
        if (original) return original;
        if (violation.constraint === PEOPLE_CONSTRAINTS.membersCpf ||
            violation.constraint === PEOPLE_CONSTRAINTS.membersEmail ||
            violation.constraint === PEOPLE_CONSTRAINTS.membersUserId) {
          throw PeopleManagementDomainError.duplicateMember([
            violation.constraint === PEOPLE_CONSTRAINTS.membersCpf ? 'cpf'
              : violation.constraint === PEOPLE_CONSTRAINTS.membersEmail ? 'email' : 'userId',
          ]);
        }
      }
      if (violation.constraint === PEOPLE_CONSTRAINTS.auditIdempotencyKey) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(idempotencyKey);
      }
      throw error;
    }
  }

  async save(member: Member, auditMetadata?: MemberAuditMetadata): Promise<void> {
    const snapshot = member.toSnapshot();
    try {
      await this.db.transaction(async (tx) => {
        const updated = await tx.update(members).set({
          userId: snapshot.userId,
          fullName: snapshot.fullName,
          cnpj: snapshot.cnpj,
          phoneCountryCode: snapshot.phoneCountryCode,
          phoneAreaCode: snapshot.phoneAreaCode,
          phoneNumber: snapshot.phoneNumber,
          email: snapshot.email,
          addressStreet: snapshot.addressStreet,
          addressNumber: snapshot.addressNumber,
          addressComplement: snapshot.addressComplement,
          addressNeighborhood: snapshot.addressNeighborhood,
          addressCity: snapshot.addressCity,
          addressState: snapshot.addressState,
          addressZipCode: snapshot.addressZipCode,
          addressCountry: snapshot.addressCountry,
          status: snapshot.status,
          updatedAt: snapshot.updatedAt,
        }).where(eq(members.memberId, snapshot.memberId)).returning({ memberId: members.memberId });
        if (updated.length === 0) throw PeopleManagementDomainError.notFound(snapshot.memberId);
        if (auditMetadata) await tx.insert(memberAuditEvents).values(this.auditRow(snapshot.memberId, auditMetadata));
      });
    } catch (error) {
      if (error instanceof PeopleManagementDomainError) throw error;
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;
      if (violation.constraint === PEOPLE_CONSTRAINTS.membersEmail) {
        throw PeopleManagementDomainError.duplicateMember(['email']);
      }
      if (violation.constraint === PEOPLE_CONSTRAINTS.membersUserId) {
        throw PeopleManagementDomainError.userAlreadyLinked(snapshot.memberId, snapshot.userId ?? '');
      }
      if (violation.constraint === PEOPLE_CONSTRAINTS.auditIdempotencyKey && auditMetadata) {
        const [existing] = await this.db.select({ memberId: memberAuditEvents.memberId, eventType: memberAuditEvents.eventType })
          .from(memberAuditEvents)
          .where(eq(memberAuditEvents.idempotencyKey, auditMetadata.idempotencyKey)).limit(1);
        const isReplay = existing !== undefined &&
          existing.memberId === snapshot.memberId &&
          existing.eventType === auditMetadata.eventType;
        if (isReplay) return;
        throw PeopleManagementDomainError.idempotencyKeyConflict(auditMetadata.idempotencyKey);
      }
      throw error;
    }
  }

  async findProcessedOperation(idempotencyKey: string): Promise<{ memberId: string; eventType: MemberAuditEventType } | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db.select({ memberId: memberAuditEvents.memberId, eventType: memberAuditEvents.eventType })
      .from(memberAuditEvents).where(eq(memberAuditEvents.idempotencyKey, idempotencyKey)).limit(1);
    return row ? { memberId: row.memberId, eventType: row.eventType as MemberAuditEventType } : null;
  }

  withTransaction(transaction: TransactionContext): MemberRepository {
    return new DrizzleORMMemberRepository(unwrapTransactionContext(transaction), { generateEventId: this.generateEventId });
  }

  private auditRow(memberId: string, audit: MemberAuditMetadata) {
    return {
      eventId: this.generateEventId(),
      memberId,
      eventType: audit.eventType,
      previousStatus: audit.previousStatus,
      newStatus: audit.newStatus,
      reason: audit.reason ?? null,
      actorId: audit.actorId,
      correlationId: audit.correlationId,
      idempotencyKey: audit.idempotencyKey,
    };
  }
}
