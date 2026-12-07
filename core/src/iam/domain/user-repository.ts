import type { User } from './user';
import type { UserStatus } from './user-status';

export const UserAuditEventType = {
  USER_CREATED: 'UserCreated',
  USER_CREDENTIALS_UPDATED: 'UserCredentialsUpdated',
  USER_INACTIVATED: 'UserInactivated',
  USER_ACTIVATED: 'UserActivated',
} as const;
export type UserAuditEventType = (typeof UserAuditEventType)[keyof typeof UserAuditEventType];

/**
 * Metadados da trilha de auditoria (`iam_audit_events`), definidos na decisão A4:
 *  - criação: `previousStatus = null`, `newStatus = ACTIVE`, `details = { role }`
 *  - credenciais: `newStatus` = status atual; `details` NUNCA contém valores sensíveis
 */
export interface UserAuditMetadata {
  eventType: UserAuditEventType;
  previousStatus: UserStatus | null;
  newStatus: UserStatus;
  actorId: string;
  correlationId: string;
  /** Chave `X-Idempotency-Key` da operação (ADR-009). */
  idempotencyKey: string;
  details?: Record<string, unknown>;
}

/**
 * Lançado quando a mesma `X-Idempotency-Key` já foi usada por OUTRA operação
 * (outro usuário ou outro tipo de evento). Replays legítimos NÃO lançam este erro.
 * O mapeamento para HTTP é decidido no Step 4.
 */
export class IdempotencyKeyConflictError extends Error {
  constructor(readonly idempotencyKey: string) {
    super('The idempotency key was already used by a different operation.');
    this.name = 'IdempotencyKeyConflictError';
  }
}

/** Interface do repositório (spec §4.5.11). `Promise<User null |>` da spec é lido como `User | null`. */
export interface UserRepository {
  findById(userId: string): Promise<User | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;

  /**
   * Persiste usuário + evento de auditoria atomicamente.
   * Replay da mesma chave devolve o usuário original (ADR-009); e-mail duplicado
   * lança `IamDomainError.emailAlreadyInUse`.
   */
  create(user: User, idempotencyKey: string, auditMetadata: UserAuditMetadata): Promise<User>;

  /**
   * Persiste e-mail, hash e status (nunca `role` nem `createdAt`) e, quando informado,
   * o evento de auditoria, atomicamente. Replay da mesma operação (mesma chave, mesmo
   * usuário e mesmo tipo de evento) resolve sem efeito (a operação original já foi aplicada).
   */
  save(user: User, auditMetadata?: UserAuditMetadata): Promise<void>;

  /**
   * Adição ao contrato da spec (necessária para A7): informa se a chave já foi consumida
   * por algum evento de auditoria. Permite ao service devolver o resultado original
   * ANTES de avaliar a transição de estado (replay → 204, não 409).
   */
  isIdempotencyKeyProcessed(idempotencyKey: string): Promise<boolean>;
}
