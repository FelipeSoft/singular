import { and, arrayContains, asc, count, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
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
import { memberAccounts, memberAuditEvents, members, PEOPLE_CONSTRAINTS, type MemberRow } from './schema';
import type { MemberAccount } from '../domain/member-props';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const escapeLike = (term: string): string => term.replace(/[\\%_]/g, (char) => `\\${char}`);

function toProps(row: MemberRow, accounts: MemberAccount[]): MemberProps {
  return {
    memberId: row.memberId,
    accounts,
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
    memberAffiliationTypes: [...row.memberAffiliationTypes],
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
    return this.hydrateOne(row);
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<Member | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db.select().from(members).where(eq(members.idempotencyKey, idempotencyKey)).limit(1);
    return this.hydrateOne(row);
  }

  async findByCpf(cpf: string): Promise<Member | null> {
    const normalized = normalizeCpf(cpf);
    const [row] = await this.db.select().from(members).where(eq(members.cpf, normalized)).limit(1);
    return this.hydrateOne(row);
  }

  async findByEmail(email: string): Promise<Member | null> {
    const [row] = await this.db.select().from(members).where(eq(members.email, normalizeEmail(email))).limit(1);
    return this.hydrateOne(row);
  }

  async findByUserId(userId: string): Promise<Member | null> {
    if (!UUID_PATTERN.test(userId)) return null;
    const [link] = await this.db.select({ memberId: memberAccounts.memberId }).from(memberAccounts)
      .where(eq(memberAccounts.userId, userId)).limit(1);
    if (!link) return null;
    const [row] = await this.db.select().from(members).where(eq(members.memberId, link.memberId)).limit(1);
    return this.hydrateOne(row);
  }

  async findLinkedUserIds(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0 || userIds.length > 100) throw new Error('userIds must contain from 1 to 100 IDs');
    const valid = [...new Set(userIds)].filter((id) => UUID_PATTERN.test(id));
    if (valid.length !== userIds.length) throw new Error('userIds must contain valid unique UUIDs');
    const rows = await this.db
      .select({ userId: memberAccounts.userId })
      .from(memberAccounts)
      .where(inArray(memberAccounts.userId, valid));
    return rows.map((row) => row.userId);
  }

  async findManyByIds(memberIds: string[]): Promise<Member[]> {
    if (memberIds.length === 0 || memberIds.length > 100) throw new Error('memberIds must contain from 1 to 100 IDs');
    const valid = [...new Set(memberIds)].filter((id) => UUID_PATTERN.test(id));
    if (valid.length !== memberIds.length) throw new Error('memberIds must contain valid UUIDs');
    if (valid.length === 0) return [];
    const rows = await this.db.select().from(members).where(inArray(members.memberId, valid));
    const accounts = await this.loadAccounts(rows.map((row) => row.memberId));
    return rows.map((row) => Member.with(toProps(row, accounts.get(row.memberId) ?? [])));
  }

  async findPage(criteria: MemberPageCriteria): Promise<MemberPage> {
    const filters: SQL[] = [];
    if (criteria.memberAffiliationType) filters.push(arrayContains(members.memberAffiliationTypes, [criteria.memberAffiliationType]));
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
        fullName: members.fullName,
        cpf: members.cpf,
        cnpj: members.cnpj,
        phoneCountryCode: members.phoneCountryCode,
        phoneAreaCode: members.phoneAreaCode,
        phoneNumber: members.phoneNumber,
        email: members.email,
        addressCity: members.addressCity,
        addressState: members.addressState,
        memberAffiliationTypes: members.memberAffiliationTypes,
        status: members.status,
        createdAt: members.createdAt,
        updatedAt: members.updatedAt,
      }).from(members).where(where)
        .orderBy(desc(members.createdAt), desc(members.memberId))
        .limit(criteria.limit)
        .offset((criteria.page - 1) * criteria.limit),
      this.db.select({ total: count() }).from(members).where(where),
    ]);
    const accounts = await this.loadAccounts(rows.map((row) => row.memberId));
    return {
      items: rows.map((row) => ({ ...row, accounts: accounts.get(row.memberId) ?? [] })),
      total: totals?.total ?? 0,
    };
  }

  async create(member: Member, idempotencyKey: string, auditMetadata: MemberAuditMetadata): Promise<Member> {
    if (auditMetadata.idempotencyKey !== idempotencyKey) throw new Error('auditMetadata.idempotencyKey must match the creation idempotencyKey');
    const snapshot = member.toSnapshot();
    try {
      await this.db.transaction(async (tx) => {
        const { accounts, ...row } = snapshot;
        await tx.insert(members).values({ ...row, idempotencyKey });
        if (accounts.length > 0) {
          await tx.insert(memberAccounts).values(accounts.map((account) => ({ memberId: snapshot.memberId, ...account })));
        }
        await tx.insert(memberAuditEvents).values(this.auditRow(snapshot.memberId, auditMetadata));
      });
      return member;
    } catch (error) {
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;
      if (violation.constraint === PEOPLE_CONSTRAINTS.membersIdempotencyKey ||
          violation.constraint === PEOPLE_CONSTRAINTS.membersCpf ||
          violation.constraint === PEOPLE_CONSTRAINTS.membersEmail ||
          violation.constraint === PEOPLE_CONSTRAINTS.accountsUserId) {
        const original = await this.findByIdempotencyKey(idempotencyKey);
        if (original) return original;
        if (violation.constraint === PEOPLE_CONSTRAINTS.membersCpf ||
            violation.constraint === PEOPLE_CONSTRAINTS.membersEmail ||
            violation.constraint === PEOPLE_CONSTRAINTS.accountsUserId) {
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
          memberAffiliationTypes: snapshot.memberAffiliationTypes,
          updatedAt: snapshot.updatedAt,
        }).where(eq(members.memberId, snapshot.memberId)).returning({ memberId: members.memberId });
        if (updated.length === 0) throw PeopleManagementDomainError.notFound(snapshot.memberId);
        await this.syncAccounts(tx as unknown as DrizzleDatabase, snapshot.memberId, snapshot.accounts);
        if (auditMetadata) await tx.insert(memberAuditEvents).values(this.auditRow(snapshot.memberId, auditMetadata));
      });
    } catch (error) {
      if (error instanceof PeopleManagementDomainError) throw error;
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;
      if (violation.constraint === PEOPLE_CONSTRAINTS.membersEmail) {
        throw PeopleManagementDomainError.duplicateMember(['email']);
      }
      if (violation.constraint === PEOPLE_CONSTRAINTS.accountsUserId ||
          violation.constraint === PEOPLE_CONSTRAINTS.accountsMemberRole) {
        throw PeopleManagementDomainError.userAlreadyLinked(snapshot.memberId, '');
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

  private async hydrateOne(row: MemberRow | undefined): Promise<Member | null> {
    if (!row) return null;
    const accounts = await this.loadAccounts([row.memberId]);
    return Member.with(toProps(row, accounts.get(row.memberId) ?? []));
  }

  /** Contas ligadas (uma por vínculo), na ordem em que foram ligadas. */
  private async loadAccounts(memberIds: string[]): Promise<Map<string, MemberAccount[]>> {
    const byMember = new Map<string, MemberAccount[]>();
    if (memberIds.length === 0) return byMember;
    const rows = await this.db.select().from(memberAccounts)
      .where(inArray(memberAccounts.memberId, memberIds))
      .orderBy(asc(memberAccounts.linkedAt), asc(memberAccounts.role));
    for (const row of rows) {
      const list = byMember.get(row.memberId) ?? [];
      list.push({ userId: row.userId, role: row.role });
      byMember.set(row.memberId, list);
    }
    return byMember;
  }

  /** Grava as contas do snapshot: remove as que saíram e insere as novas. */
  private async syncAccounts(tx: DrizzleDatabase, memberId: string, accounts: MemberAccount[]): Promise<void> {
    const current = await tx.select().from(memberAccounts).where(eq(memberAccounts.memberId, memberId));
    const keep = new Set(accounts.map((account) => `${account.userId}:${account.role}`));
    for (const row of current) {
      if (!keep.has(`${row.userId}:${row.role}`)) {
        await tx.delete(memberAccounts).where(and(eq(memberAccounts.memberId, memberId), eq(memberAccounts.userId, row.userId)));
      }
    }
    const existing = new Set(current.map((row) => `${row.userId}:${row.role}`));
    const added = accounts.filter((account) => !existing.has(`${account.userId}:${account.role}`));
    if (added.length > 0) await tx.insert(memberAccounts).values(added.map((account) => ({ memberId, ...account })));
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
