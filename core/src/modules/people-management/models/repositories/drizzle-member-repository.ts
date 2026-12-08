import { and, count, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { toTransactionContext, unwrapTransactionContext, type DrizzleDatabase } from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { onlyDigits } from '../domain/documents';
import { normalizeEmail } from '../domain/email';
import { Member } from '../domain/member';
import type { MemberProps } from '../domain/member-props';
import { PeopleManagementDomainError } from '../domain/people-management-domain-error';
import type {
  MemberAuditEventType,
  MemberAuditMetadata,
  MemberPage,
  MemberPageCriteria,
  MemberRepository,
  ProcessedMemberOperation,
} from './member-repository';
import { findPgUniqueViolation } from './pg-errors';
import { MEMBER_CONSTRAINTS, memberAuditEvents, members, type MemberRow } from './schema';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const escapeLike = (term: string): string => term.replace(/[\\%_]/g, (char) => `\\${char}`);

function toProps(row: MemberRow): MemberProps {
  const { idempotencyKey: _ignored, ...props } = row;
  return props;
}

const DUPLICATE_FIELD: Record<string, string> = {
  [MEMBER_CONSTRAINTS.cpf]: 'cpf',
  [MEMBER_CONSTRAINTS.cnpj]: 'cnpj',
  [MEMBER_CONSTRAINTS.email]: 'email',
};

/** Implementação Drizzle (spec §4.4.13). */
export class DrizzleORMMemberRepository implements MemberRepository {
  private readonly generateEventId: () => string;

  constructor(
    private readonly db: DrizzleDatabase,
    deps: { generateEventId?: () => string } = {},
  ) {
    this.generateEventId = deps.generateEventId ?? (() => uuidv7());
  }

  private async findOne(where: SQL): Promise<Member | null> {
    const [row] = await this.db.select().from(members).where(where).limit(1);
    return row ? Member.with(toProps(row)) : null;
  }

  findById(memberId: string): Promise<Member | null> {
    return UUID_PATTERN.test(memberId) ? this.findOne(eq(members.memberId, memberId)) : Promise.resolve(null);
  }

  findByIdempotencyKey(idempotencyKey: string): Promise<Member | null> {
    return UUID_PATTERN.test(idempotencyKey) ? this.findOne(eq(members.idempotencyKey, idempotencyKey)) : Promise.resolve(null);
  }

  findByCpf(cpf: string): Promise<Member | null> {
    return this.findOne(eq(members.cpf, onlyDigits(cpf)));
  }

  findByCnpj(cnpj: string): Promise<Member | null> {
    return this.findOne(eq(members.cnpj, onlyDigits(cnpj)));
  }

  findByEmail(email: string): Promise<Member | null> {
    return this.findOne(eq(members.email, normalizeEmail(email)));
  }

  findByUserId(userId: string): Promise<Member | null> {
    return UUID_PATTERN.test(userId) ? this.findOne(eq(members.userId, userId)) : Promise.resolve(null);
  }

  async findManyByIds(memberIds: string[]): Promise<Member[]> {
    const ids = [...new Set(memberIds)].filter((id) => UUID_PATTERN.test(id));
    if (ids.length === 0) return [];
    const rows = await this.db.select().from(members).where(inArray(members.memberId, ids));
    return rows.map((row) => Member.with(toProps(row)));
  }

  async create(member: Member, idempotencyKey: string, auditMetadata: MemberAuditMetadata): Promise<Member> {
    if (auditMetadata.idempotencyKey !== idempotencyKey) {
      throw new Error('auditMetadata.idempotencyKey must match the creation idempotencyKey');
    }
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
      // Replay com os mesmos dados viola várias constraints; a chave de idempotência decide primeiro (ADR-009).
      const original = await this.findByIdempotencyKey(idempotencyKey);
      if (original) return original;
      if (violation.constraint === MEMBER_CONSTRAINTS.auditIdempotencyKey) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(idempotencyKey);
      }
      throw this.classifyDuplicate(violation.constraint, snapshot);
    }
  }

  async save(member: Member, auditMetadata?: MemberAuditMetadata): Promise<void> {
    const snapshot = member.toSnapshot();
    const { memberId, createdAt: _createdAt, ...changes } = snapshot;
    try {
      await this.db.transaction(async (tx) => {
        const updated = await tx.update(members).set(changes).where(eq(members.memberId, memberId)).returning({ memberId: members.memberId });
        if (updated.length === 0) throw PeopleManagementDomainError.notFound(memberId);
        if (auditMetadata) await tx.insert(memberAuditEvents).values(this.auditRow(memberId, auditMetadata));
      });
    } catch (error) {
      if (error instanceof PeopleManagementDomainError) throw error;
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;
      if (violation.constraint === MEMBER_CONSTRAINTS.auditIdempotencyKey && auditMetadata) {
        const processed = await this.findProcessedOperation(auditMetadata.idempotencyKey);
        if (processed && processed.memberId === memberId && processed.eventType === auditMetadata.eventType) return;
        throw PeopleManagementDomainError.idempotencyKeyConflict(auditMetadata.idempotencyKey);
      }
      throw this.classifyDuplicate(violation.constraint, snapshot);
    }
  }

  async findProcessedOperation(idempotencyKey: string): Promise<ProcessedMemberOperation | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db
      .select({ memberId: memberAuditEvents.memberId, eventType: memberAuditEvents.eventType })
      .from(memberAuditEvents)
      .where(eq(memberAuditEvents.idempotencyKey, idempotencyKey))
      .limit(1);
    return row ? { memberId: row.memberId, eventType: row.eventType as MemberAuditEventType } : null;
  }

  async findPage(criteria: MemberPageCriteria): Promise<MemberPage> {
    const filters: SQL[] = [];
    if (criteria.memberAffiliationType) filters.push(eq(members.memberAffiliationType, criteria.memberAffiliationType));
    if (criteria.status) filters.push(eq(members.status, criteria.status));
    if (criteria.memberIds) {
      if (criteria.memberIds.length === 0) return { items: [], total: 0 };
      filters.push(inArray(members.memberId, criteria.memberIds));
    }
    if (criteria.search) {
      const term = `%${escapeLike(criteria.search)}%`;
      const digits = onlyDigits(criteria.search);
      const anyOf = [ilike(members.fullName, term), ilike(members.email, term)];
      if (digits.length > 0) anyOf.push(ilike(members.cpf, `%${digits}%`));
      filters.push(or(...anyOf)!);
    }
    const where = filters.length > 0 ? and(...filters) : undefined;

    const [rows, [totals]] = await Promise.all([
      this.db
        .select()
        .from(members)
        .where(where)
        .orderBy(desc(members.createdAt), desc(members.memberId))
        .limit(criteria.limit)
        .offset((criteria.page - 1) * criteria.limit),
      this.db.select({ total: count() }).from(members).where(where),
    ]);
    return { items: rows.map((row) => Member.with(toProps(row))), total: totals?.total ?? 0 };
  }

  inTransaction<T>(work: (repository: MemberRepository, transaction: TransactionContext) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      const executor = tx as unknown as DrizzleDatabase;
      return work(new DrizzleORMMemberRepository(executor, { generateEventId: this.generateEventId }), toTransactionContext(executor));
    });
  }

  /** Repositório equivalente dentro de uma transação recebida (simétrico ao IAM). */
  withTransaction(transaction: TransactionContext): MemberRepository {
    return new DrizzleORMMemberRepository(unwrapTransactionContext(transaction), { generateEventId: this.generateEventId });
  }

  private classifyDuplicate(constraint: string | undefined, snapshot: MemberProps): Error {
    if (constraint === MEMBER_CONSTRAINTS.userId) return PeopleManagementDomainError.userAlreadyLinked(snapshot.memberId, snapshot.userId ?? '');
    const field = constraint ? DUPLICATE_FIELD[constraint] : undefined;
    return PeopleManagementDomainError.duplicateMember(field ? [field] : []);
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
