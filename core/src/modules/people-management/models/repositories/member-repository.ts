import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Member } from '../domain/member';
import type { MemberAffiliationType } from '../domain/member-affiliation-type';
import type { MemberStatus } from '../domain/member-status';

export const MemberAuditEventType = {
  MEMBER_REGISTERED: 'MemberRegistered',
  MEMBER_USER_LINKED: 'MemberUserLinked',
  MEMBER_DETAILS_UPDATED: 'MemberDetailsUpdated',
  MEMBER_INACTIVATED: 'MemberInactivated',
  MEMBER_REACTIVATED: 'MemberReactivated',
} as const;
export type MemberAuditEventType = (typeof MemberAuditEventType)[keyof typeof MemberAuditEventType];

/** Trilha de auditoria (`member_audit_events`, 02 §3). `reason` nunca leva dados pessoais. */
export interface MemberAuditMetadata {
  eventType: MemberAuditEventType;
  previousStatus: MemberStatus | null;
  newStatus: MemberStatus;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  reason?: string | null;
}

export interface ProcessedMemberOperation {
  memberId: string;
  eventType: MemberAuditEventType;
}

export interface MemberPageCriteria {
  page: number;
  limit: number;
  memberAffiliationType?: MemberAffiliationType;
  status?: MemberStatus;
  /** Trecho do nome, do e-mail ou dos dígitos do CPF, sem diferenciar maiúsculas. */
  search?: string;
  /** Restringe a página a estes membros (escopo de `STUDENT`). */
  memberIds?: string[];
}

export interface MemberPage {
  items: Member[];
  total: number;
}

/** Interface do repositório (spec §4.4.12) + paginação, replay e transação (como no IAM). */
export interface MemberRepository {
  findById(memberId: string): Promise<Member | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Member | null>;
  findByCpf(cpf: string): Promise<Member | null>;
  findByCnpj(cnpj: string): Promise<Member | null>;
  findByEmail(email: string): Promise<Member | null>;
  findByUserId(userId: string): Promise<Member | null>;
  findManyByIds(memberIds: string[]): Promise<Member[]>;

  /**
   * Persiste membro + evento de auditoria atomicamente. Replay da mesma chave devolve o membro
   * original (ADR-009); CPF, CNPJ, e-mail ou `userId` repetidos lançam `MEMBER_DUPLICATE_RECORD`.
   */
  create(member: Member, idempotencyKey: string, auditMetadata: MemberAuditMetadata): Promise<Member>;

  /** Persiste cadastro, vínculo e status e, quando informado, o evento de auditoria, atomicamente. */
  save(member: Member, auditMetadata?: MemberAuditMetadata): Promise<void>;

  /** Qual operação já consumiu a chave (membro + tipo de evento), ou `null` (replay x reuso indevido). */
  findProcessedOperation(idempotencyKey: string): Promise<ProcessedMemberOperation | null>;

  /** `GET /api/v1/members`: ordem `createdAt` decrescente com `memberId` decrescente de desempate (ADR-020). */
  findPage(criteria: MemberPageCriteria): Promise<MemberPage>;

  /** Executa `work` numa transação nova; o contexto opaco é repassado ao IAM (B6). */
  inTransaction<T>(work: (repository: MemberRepository, transaction: TransactionContext) => Promise<T>): Promise<T>;
}
