import { eq } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { normalizeEmail } from '../../domain/email';
import { IamDomainError } from '../../domain/iam-domain-error';
import { User } from '../../domain/user';
import type { UserProps } from '../../domain/user-props';
import {
  IdempotencyKeyConflictError,
  type UserAuditMetadata,
  type UserRepository,
} from '../../domain/user-repository';
import { findPgUniqueViolation } from './pg-errors';
import { IAM_CONSTRAINTS, iamAuditEvents, users, type UserRow } from './schema';

/**
 * Conexão OU transação (`tx`) do Drizzle. Ambas expõem `.transaction()`; chamada sobre
 * uma `tx`, vira SAVEPOINT, então uma falha aqui desfaz só o trabalho do repositório e
 * não aborta a transação externa de quem o chamou.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DrizzleDatabase = PgDatabase<NodePgQueryResultHKT, any>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
        throw new IdempotencyKeyConflictError(idempotencyKey);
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
        throw new IdempotencyKeyConflictError(auditMetadata.idempotencyKey);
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

