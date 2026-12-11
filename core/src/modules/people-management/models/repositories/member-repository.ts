import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Member } from '../domain/member';
import type { MemberAffiliationType } from '../domain/member-affiliation-type';
import type { MemberStatus } from '../domain/member-status';

export const MemberAuditEventType = {
  MEMBER_CREATED: 'MemberCreated',
  MEMBER_UPDATED: 'MemberUpdated',
  MEMBER_INACTIVATED: 'MemberInactivated',
  MEMBER_REACTIVATED: 'MemberReactivated',
  MEMBER_USER_LINKED: 'MemberUserLinked',
} as const;

export type MemberAuditEventType = (typeof MemberAuditEventType)[keyof typeof MemberAuditEventType];

export interface MemberAuditMetadata {
  eventType: MemberAuditEventType;
  previousStatus: MemberStatus | null;
  newStatus: MemberStatus;
  reason?: string | null;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
}

export interface MemberPageCriteria {
  page: number;
  limit: number;
  memberAffiliationType?: MemberAffiliationType;
  status?: MemberStatus;
  search?: string;
  memberIds?: string[];
}

export interface MemberSummaryRow {
  memberId: string;
  userId: string | null;
  fullName: string;
  cpf: string;
  cnpj: string | null;
  phoneCountryCode: string;
  phoneAreaCode: string;
  phoneNumber: string;
  email: string;
  addressCity: string;
  addressState: string;
  memberAffiliationType: MemberAffiliationType;
  status: MemberStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberPage {
  items: MemberSummaryRow[];
  total: number;
}

export interface MemberRepository {
  findById(memberId: string): Promise<Member | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Member | null>;
  findByCpf(cpf: string): Promise<Member | null>;
  findByEmail(email: string): Promise<Member | null>;
  findByUserId(userId: string): Promise<Member | null>;
  findLinkedUserIds(userIds: string[]): Promise<string[]>;
  findManyByIds(memberIds: string[]): Promise<Member[]>;
  findPage(criteria: MemberPageCriteria): Promise<MemberPage>;
  create(member: Member, idempotencyKey: string, auditMetadata: MemberAuditMetadata): Promise<Member>;
  save(member: Member, auditMetadata?: MemberAuditMetadata): Promise<void>;
  findProcessedOperation(idempotencyKey: string): Promise<{ memberId: string; eventType: MemberAuditEventType } | null>;
  withTransaction(transaction: TransactionContext): MemberRepository;
}
