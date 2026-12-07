import { and, count, desc, eq, ilike, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { unwrapTransactionContext, type DrizzleDatabase } from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { normalizeEmail } from '../domain/email';
import { IamDomainError } from '../domain/iam-domain-error';
import { User } from '../domain/user';
import type { UserProps } from '../domain/user-props';
import type {
  ProcessedOperation,
  UserAuditEventType,
  UserAuditMetadata,
  UserPage,
  UserPageCriteria,
  UserRepository,
} from './user-repository';
import { findPgUniqueViolation } from './pg-errors';
import { IAM_CONSTRAINTS, iamAuditEvents, users, type UserRow } from './schema';

export type { DrizzleDatabase };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Escapa os curingas do LIKE (`\`, `%`, `_`) para que o termo de busca seja tratado literalmente. */
const escapeLike = (term: string): string => term.replace(/[\\%_]/g, (char) => `\\${char}`);

function toProps(row: UserRow): UserProps {
  return {
    userId: row.userId,
    email: row.email,
    passwordHash: row.passwordHash,
    role: row.role,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleORMUserRepository implements UserRepository {
  private readonly generateEventId: () => string;

  constructor(
    private readonly db: DrizzleDatabase,
    deps: { generateEventId?: () => string } = {},
  ) {
    this.generateEventId = deps.generateEventId ?? (() => uuidv7());
  }

  async findById(userId: string): Promise<User | null> {
    if (!UUID_PATTERN.test(userId)) return null;
    const [row] = await this.db.select().from(users).where(eq(users.userId, userId)).limit(1);
    return row ? User.with(toProps(row)) : null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<User | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db.select().from(users).where(eq(users.idempotencyKey, idempotencyKey)).limit(1);
    return row ? User.with(toProps(row)) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, normalizeEmail(email))).limit(1);
    return row ? User.with(toProps(row)) : null;
  }

  async create(user: User, idempotencyKey: string, auditMetadata: UserAuditMetadata): Promise<User> {
    if (auditMetadata.idempotencyKey !== idempotencyKey) {
      throw new Error('auditMetadata.idempotencyKey must match the creation idempotencyKey');
    }
    const snapshot = user.toSnapshot();

    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(users).values({ ...snapshot, idempotencyKey });
        await tx.insert(iamAuditEvents).values(this.auditRow(snapshot.userId, auditMetadata));
      });
      return user;
    } catch (error) {
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;

      if (
        violation.constraint === IAM_CONSTRAINTS.usersIdempotencyKey ||
        violation.constraint === IAM_CONSTRAINTS.usersEmail
      ) {
        // Um replay com o mesmo e-mail viola as duas constraints e o PG reporta qualquer
        // uma delas: a chave de idempotência sempre decide primeiro (ADR-009).
        const original = await this.findByIdempotencyKey(idempotencyKey);
        if (original) return original;
        if (violation.constraint === IAM_CONSTRAINTS.usersEmail) {
          throw IamDomainError.emailAlreadyInUse(snapshot.email);
        }
        throw error;
      }
      if (violation.constraint === IAM_CONSTRAINTS.auditIdempotencyKey) {
        throw IamDomainError.idempotencyKeyConflict(idempotencyKey);
      }
      throw error;
    }
  }

  async save(user: User, auditMetadata?: UserAuditMetadata): Promise<void> {
    const snapshot = user.toSnapshot();

    try {
      await this.db.transaction(async (tx) => {
        const updated = await tx
          .update(users)
          .set({
            email: snapshot.email,
            passwordHash: snapshot.passwordHash,
            status: snapshot.status,
            updatedAt: snapshot.updatedAt,
          })
          .where(eq(users.userId, snapshot.userId))
          .returning({ userId: users.userId });
        if (updated.length === 0) throw IamDomainError.userNotFound(snapshot.userId);

        if (auditMetadata) {
          await tx.insert(iamAuditEvents).values(this.auditRow(snapshot.userId, auditMetadata));
        }
      });
    } catch (error) {
      if (error instanceof IamDomainError) throw error;
      const violation = findPgUniqueViolation(error);
      if (!violation) throw error;

      if (violation.constraint === IAM_CONSTRAINTS.usersEmail) {
        throw IamDomainError.emailAlreadyInUse(snapshot.email);
      }
      if (violation.constraint === IAM_CONSTRAINTS.auditIdempotencyKey && auditMetadata) {
        const [existing] = await this.db
          .select({ userId: iamAuditEvents.userId, eventType: iamAuditEvents.eventType })
          .from(iamAuditEvents)
          .where(eq(iamAuditEvents.idempotencyKey, auditMetadata.idempotencyKey))
          .limit(1);
        const isReplay =
          existing !== undefined &&
          existing.userId === snapshot.userId &&
          existing.eventType === auditMetadata.eventType;
        if (isReplay) return; // a operação original já foi aplicada; esta tentativa foi desfeita
        throw IamDomainError.idempotencyKeyConflict(auditMetadata.idempotencyKey);
      }
      throw error;
    }
  }

  async isIdempotencyKeyProcessed(idempotencyKey: string): Promise<boolean> {
    if (!UUID_PATTERN.test(idempotencyKey)) return false;
    const [row] = await this.db
      .select({ eventId: iamAuditEvents.eventId })
      .from(iamAuditEvents)
      .where(eq(iamAuditEvents.idempotencyKey, idempotencyKey))
      .limit(1);
    return row !== undefined;
  }

  async findProcessedOperation(idempotencyKey: string): Promise<ProcessedOperation | null> {
    if (!UUID_PATTERN.test(idempotencyKey)) return null;
    const [row] = await this.db
      .select({ userId: iamAuditEvents.userId, eventType: iamAuditEvents.eventType })
      .from(iamAuditEvents)
      .where(eq(iamAuditEvents.idempotencyKey, idempotencyKey))
      .limit(1);
    return row ? { userId: row.userId, eventType: row.eventType as UserAuditEventType } : null;
  }

  async findPage(criteria: UserPageCriteria): Promise<UserPage> {
    const filters: SQL[] = [];
    if (criteria.role) filters.push(eq(users.role, criteria.role));
    if (criteria.status) filters.push(eq(users.status, criteria.status));
    if (criteria.search) filters.push(ilike(users.email, `%${escapeLike(criteria.search)}%`));
    const where = filters.length > 0 ? and(...filters) : undefined;

    const [items, [totals]] = await Promise.all([
      this.db
        .select({
          userId: users.userId,
          email: users.email,
          role: users.role,
          status: users.status,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(where)
        .orderBy(desc(users.createdAt), desc(users.userId))
        .limit(criteria.limit)
        .offset((criteria.page - 1) * criteria.limit),
      this.db.select({ total: count() }).from(users).where(where),
    ]);
    return { items, total: totals?.total ?? 0 };
  }

  withTransaction(transaction: TransactionContext): UserRepository {
    return new DrizzleORMUserRepository(unwrapTransactionContext(transaction), { generateEventId: this.generateEventId });
  }

  private auditRow(userId: string, audit: UserAuditMetadata) {
    return {
      eventId: this.generateEventId(),
      userId,
      eventType: audit.eventType,
      previousStatus: audit.previousStatus,
      newStatus: audit.newStatus,
      actorId: audit.actorId,
      correlationId: audit.correlationId,
      idempotencyKey: audit.idempotencyKey,
      details: audit.details ?? {},
    };
  }
}

