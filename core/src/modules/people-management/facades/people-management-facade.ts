import type { MemberProps } from '../models/domain/member-props';
import type { MemberRepository } from '../models/repositories/member-repository';

export interface MemberSummary {
  memberId: string;
  userId: string | null;
  fullName: string;
  status: MemberProps['status'];
  /** Vínculos da pessoa (multi-vínculo, 2026-12-12). */
  roles: MemberProps['memberAffiliationTypes'];
}
export interface ValidateMemberForEnrollmentInput { memberId: string; requiredRole: 'STUDENT'; correlationId: string }
export interface ValidateMemberForEnrollmentOutput { exists: boolean; isActive: boolean; hasRequiredRole: boolean; member: MemberSummary | null }
export interface ValidateStudentMembershipInput { userId: string; memberId: string | null; targetStudentId: string; correlationId: string }
export interface ValidateStudentMembershipOutput { isValid: boolean; resolvedMemberId: string | null }
export interface ValidateTeacherForAssignmentInput { teacherId: string; correlationId: string }
export interface ValidateTeacherForAssignmentOutput { exists: boolean; isActive: boolean; isTeacher: boolean; member: MemberSummary | null }
export interface ValidateRequesterScopeInput { requesterUserId: string; requesterMemberId?: string | null; allowedRoles: ('STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF')[]; correlationId: string }
export interface ValidateRequesterScopeOutput { isAuthorized: boolean; resolvedMemberId: string | null; roles: MemberProps['memberAffiliationTypes']; reason: string | null }
export interface GetMembersForReportInput { memberIds?: string[]; memberAffiliationType?: MemberProps['memberAffiliationTypes'][number] | null; status?: MemberProps['status'] | null; requestedByMemberId: string; correlationId: string }
export interface GetMembersForReportOutput { members: MemberProps[]; totalCount: number }
export interface GetMemberContactsInput { memberIds: string[]; correlationId: string }
export interface MemberContact { memberId: string; fullName: string; email: string; phone: string }
export interface GetMemberContactsOutput { contacts: MemberContact[] }

/**
 * `userId` do resumo = conta ligada ao vínculo em questão (uma conta por role, 2026-12-12): a conta usada
 * no login em `findMemberByUserId`, a conta de professor em `validateTeacherForAssignment` etc.
 */
function summary(props: MemberProps, userId: string | null): MemberSummary {
  return { memberId: props.memberId, userId, fullName: props.fullName, status: props.status, roles: [...props.memberAffiliationTypes] };
}

const accountOf = (props: MemberProps, role: MemberProps['memberAffiliationTypes'][number]): string | null =>
  props.accounts.find((account) => account.role === role)?.userId ?? null;

function formatPhone(country: string, area: string, number: string): string {
  if (number.length === 9) return `+${country} (${area}) ${number[0]} ${number.slice(1, 5)}-${number.slice(5)}`;
  if (number.length === 8) return `+${country} (${area}) ${number.slice(0, 4)}-${number.slice(4)}`;
  return `+${country} (${area}) ${number}`;
}

export class PeopleManagementFacade {
  constructor(private readonly memberRepository: MemberRepository) {}

  async validateMemberForEnrollment(input: ValidateMemberForEnrollmentInput): Promise<ValidateMemberForEnrollmentOutput> {
    const member = await this.memberRepository.findById(input.memberId);
    if (!member) return { exists: false, isActive: false, hasRequiredRole: false, member: null };
    const props = member.toSnapshot();
    return { exists: true, isActive: props.status === 'ACTIVE', hasRequiredRole: props.memberAffiliationTypes.includes('STUDENT'), member: summary(props, accountOf(props, 'STUDENT')) };
  }

  async validateStudentMembership(input: ValidateStudentMembershipInput): Promise<ValidateStudentMembershipOutput> {
    if (!input.memberId) return { isValid: false, resolvedMemberId: null };
    const actorByUser = await this.memberRepository.findByUserId(input.userId);
    const actor = await this.memberRepository.findById(input.memberId);
    const target = await this.memberRepository.findById(input.targetStudentId);
    const isValid = !!actorByUser &&
      !!actor &&
      !!target &&
      actorByUser.memberId === actor.memberId &&
      actor.memberId === target.memberId &&
      target.status === 'ACTIVE' &&
      target.hasAffiliation('STUDENT');
    return { isValid, resolvedMemberId: isValid ? actor.memberId : null };
  }

  async validateTeacherForAssignment(input: ValidateTeacherForAssignmentInput): Promise<ValidateTeacherForAssignmentOutput> {
    const member = await this.memberRepository.findById(input.teacherId);
    if (!member) return { exists: false, isActive: false, isTeacher: false, member: null };
    const props = member.toSnapshot();
    return { exists: true, isActive: props.status === 'ACTIVE', isTeacher: props.memberAffiliationTypes.includes('TEACHER'), member: summary(props, accountOf(props, 'TEACHER')) };
  }

  async findMemberByUserId(userId: string, _correlationId: string): Promise<MemberSummary | null> {
    const member = await this.memberRepository.findByUserId(userId);
    return member ? summary(member.toSnapshot(), userId) : null;
  }

  async findLinkedUserIds(userIds: string[], _correlationId: string): Promise<string[]> {
    return this.memberRepository.findLinkedUserIds(userIds);
  }

  async validateRequesterScope(input: ValidateRequesterScopeInput): Promise<ValidateRequesterScopeOutput> {
    if (!input.requesterMemberId) return { isAuthorized: false, resolvedMemberId: null, roles: [], reason: 'Member is not linked to the requester' };
    const member = await this.memberRepository.findById(input.requesterMemberId);
    if (!member) return { isAuthorized: false, resolvedMemberId: null, roles: [], reason: 'Member not found' };
    const props = member.toSnapshot();
    const isAuthorized = props.status === 'ACTIVE' && props.memberAffiliationTypes.some((type) => input.allowedRoles.includes(type));
    return { isAuthorized, resolvedMemberId: props.memberId, roles: [...props.memberAffiliationTypes], reason: isAuthorized ? null : 'Member status or role is not authorized' };
  }

  async getMembersForReport(input: GetMembersForReportInput): Promise<GetMembersForReportOutput> {
    let resolved: Awaited<ReturnType<MemberRepository['findManyByIds']>>;
    if (input.memberIds?.length) {
      resolved = await this.memberRepository.findManyByIds(input.memberIds);
    } else {
      const page = await this.memberRepository.findPage({
        page: 1,
        limit: 100,
        ...(input.memberAffiliationType && { memberAffiliationType: input.memberAffiliationType }),
        ...(input.status && { status: input.status }),
      });
      resolved = [];
      for (const row of page.items) {
        const member = await this.memberRepository.findById(row.memberId);
        if (member) resolved.push(member);
      }
    }
    const snapshots = resolved.map((member) => member.toSnapshot());
    return { members: snapshots, totalCount: snapshots.length };
  }

  async getMemberContacts(input: GetMemberContactsInput): Promise<GetMemberContactsOutput> {
    if (input.memberIds.length === 0 || input.memberIds.length > 100) throw new Error('memberIds must contain from 1 to 100 IDs');
    const members = await this.memberRepository.findManyByIds(input.memberIds);
    return {
      contacts: members.map((member) => {
        const props = member.toSnapshot();
        return { memberId: props.memberId, fullName: props.fullName, email: props.email, phone: formatPhone(props.phoneCountryCode, props.phoneAreaCode, props.phoneNumber) };
      }),
    };
  }
}
