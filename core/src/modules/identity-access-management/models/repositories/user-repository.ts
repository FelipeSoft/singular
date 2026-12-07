import type { TransactionContext } from '../../../../shared/transaction-context';
import type { User } from '../domain/user';
import type { UserRole } from '../domain/user-role';
import type { UserStatus } from '../domain/user-status';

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

/** Interface do repositório (spec §4.5.11). `Promise<User null |>` da spec é lido como `User | null`. */
export interface UserRepository {
  findById(userId: string): Promise<User | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;

  /**
   * Persiste usuário + evento de auditoria atomicamente.
   * Replay da mesma chave devolve o usuário original (ADR-009); e-mail duplicado
   * lança `IamDomainError.emailAlreadyInUse`; chave já usada por outra
   * operação lança `IamDomainError.idempotencyKeyConflict` (422).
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

  /**
   * Qual operação já consumiu a chave (usuário + tipo de evento), ou `null`. Permite distinguir
   * replay legítimo (mesmo usuário e tipo) de reuso indevido da chave (422).
   */
  findProcessedOperation(idempotencyKey: string): Promise<ProcessedOperation | null>;

  /**
   * Adição ao contrato da spec (GET /api/v1/users): página de contas filtrada, ordenada por
   * `createdAt` decrescente com `userId` decrescente como desempate. Nunca inclui `passwordHash`.
   */
  findPage(criteria: UserPageCriteria): Promise<UserPage>;

  /** Repositório equivalente que opera dentro da transação recebida (B6). */
  withTransaction(transaction: TransactionContext): UserRepository;
}

export interface UserPageCriteria {
  /** Página a partir de 1. */
  page: number;
  limit: number;
  role?: UserRole;
  status?: UserStatus;
  /** Trecho do e-mail, sem diferenciar maiúsculas de minúsculas. */
  search?: string;
}

/** Projeção de leitura da conta, sem `passwordHash`. */
export interface UserSummary {
  userId: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserPage {
  items: UserSummary[];
  /** Total de contas que atendem aos filtros, independente da página. */
  total: number;
}

export interface ProcessedOperation {
  userId: string;
  eventType: UserAuditEventType;
}
