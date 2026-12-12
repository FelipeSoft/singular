import { validate as isUuid, version as uuidVersion } from 'uuid';
import type {
  GetMemberContactsOutput,
  PeopleManagementEnrollmentContract,
  ValidateMemberForEnrollmentInput,
  ValidateMemberForEnrollmentOutput,
  ValidateStudentMembershipInput,
  ValidateStudentMembershipOutput,
} from '../modules/people-management/facades/enrollment-member-contract';
import type {
  MemberSummary,
  PeopleManagementMemberLookup,
} from '../modules/people-management/facades/member-lookup-contract';
import type {
  PeopleManagementTeacherValidation,
  ValidateTeacherForAssignmentInput,
  ValidateTeacherForAssignmentOutput,
} from '../modules/people-management/facades/teacher-validation-contract';

export interface MemberContact {
  memberId: string;
  fullName: string;
  email: string;
  phone: string | null;
}

export interface GetMemberContactsInput {
  memberIds: string[];
  correlationId: string;
}

export type EnrollmentMember = NonNullable<
  ValidateMemberForEnrollmentOutput['member']
>;

export type SeededMemberInput = Omit<EnrollmentMember, 'roles'> & {
  /** Multi-vínculo: `roles` (lista) ou, por compatibilidade com os testes antigos, `role` (um só). */
  roles?: EnrollmentMember['roles'];
  role?: EnrollmentMember['roles'][number];
  email?: string;
  phone?: string | null;
  phoneCountryCode?: string;
  phoneAreaCode?: string;
  phoneNumber?: string;
};

export type ContactFields = {
  email: string;
  phoneCountryCode: string;
  phoneAreaCode: string;
  phoneNumber: string;
};

interface StoredMemberRecord extends MemberSummary {
  email: string;
  phone: string | null;
}

/**
 * Stub estrito usado enquanto a facade real não substitui a integracao deste bounded context.
 * Mantem apenas membros semeados e valida entradas, chamadas e falhas como os contratos consumidores.
 */
function formatPhone(
  countryCode: string,
  areaCode: string,
  number: string,
): string {
  const prefix = `+${countryCode} (${areaCode})`;
  if (number.length === 9) {
    return `${prefix} ${number[0]} ${number.slice(1, 5)}-${number.slice(5)}`;
  }
  if (number.length === 8) {
    return `${prefix} ${number.slice(0, 4)}-${number.slice(4)}`;
  }
  return `${prefix} ${number}`;
}

function formatMemberPhone(
  rawPhone: string | null | undefined,
): string | null {
  if (!rawPhone) {
    return null;
  }

  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) {
    return null;
  }
  if (/^\+\d+\s\(\d+\)\s/.test(rawPhone.trim())) {
    return rawPhone.trim();
  }
  if (
    digits.startsWith('55') &&
    (digits.length === 12 || digits.length === 13)
  ) {
    const ddi = digits.slice(0, 2);
    const ddd = digits.slice(2, 4);
    const subscriber = digits.slice(4);

    if (subscriber.length === 9) {
      return `+${ddi} (${ddd}) ${subscriber[0]} ${subscriber.slice(1, 5)}-${subscriber.slice(5)}`;
    }
    return `+${ddi} (${ddd}) ${subscriber.slice(0, 4)}-${subscriber.slice(4)}`;
  }
  if (digits.length > 4) {
    const ddi = digits.slice(0, 2);
    const ddd = digits.slice(2, 4);
    return `+${ddi} (${ddd}) ${digits.slice(4)}`;
  }
  return rawPhone;
}

export class StubPeopleManagementFacade
  implements
    PeopleManagementMemberLookup,
    PeopleManagementEnrollmentContract,
    PeopleManagementTeacherValidation
{
  readonly calls: Array<{ userId: string; correlationId: string }> = [];
  readonly linkedUserIdsCalls: Array<{ userIds: string[]; correlationId: string }> = [];
  readonly eligibilityCalls: ValidateMemberForEnrollmentInput[] = [];
  readonly membershipCalls: ValidateStudentMembershipInput[] = [];
  readonly contactCalls: GetMemberContactsInput[] = [];
  readonly teacherValidationCalls: ValidateTeacherForAssignmentInput[] = [];

  private readonly membersByUserId = new Map<string, StoredMemberRecord>();
  private readonly membersByMemberId = new Map<string, StoredMemberRecord>();
  private readonly contactsById = new Map<string, MemberContact>();
  private nextFailure: Error | null = null;

  seedMember(member: SeededMemberInput, contact?: ContactFields): this {
    const userKey = member.userId?.toLowerCase();
    const memberKey = member.memberId.toLowerCase();

    if (userKey && this.membersByUserId.has(userKey)) {
      throw new Error(`A member is already linked to userId ${member.userId}`);
    }
    if (this.membersByMemberId.has(memberKey)) {
      throw new Error(
        `A member is already registered with memberId ${member.memberId}`,
      );
    }

    const contactFields = contact ?? (
      member.email &&
      member.phoneCountryCode &&
      member.phoneAreaCode &&
      member.phoneNumber
        ? {
            email: member.email,
            phoneCountryCode: member.phoneCountryCode,
            phoneAreaCode: member.phoneAreaCode,
            phoneNumber: member.phoneNumber,
          }
        : undefined
    );
    const email =
      contactFields?.email ??
      member.email ??
      `${member.memberId.slice(0, 8)}@singular.test`;
    const phone = contactFields
      ? formatPhone(
          contactFields.phoneCountryCode,
          contactFields.phoneAreaCode,
          contactFields.phoneNumber,
        )
      : formatMemberPhone(member.phone);

    const stored: StoredMemberRecord = {
      memberId: member.memberId,
      userId: member.userId,
      fullName: member.fullName,
      status: member.status,
      roles: member.roles ?? (member.role ? [member.role] : []),
      email,
      phone,
    };

    if (userKey) {
      this.membersByUserId.set(userKey, stored);
    }
    this.membersByMemberId.set(memberKey, stored);
    if (contactFields || member.email || member.phone) {
      this.contactsById.set(memberKey, {
        memberId: stored.memberId,
        fullName: stored.fullName,
        email,
        phone,
      });
    }
    return this;
  }

  async findMemberByUserId(
    userId: string,
    correlationId: string,
  ): Promise<MemberSummary | null> {
    if (!isUuid(userId)) {
      throw new Error('Invalid userId: expected a UUID');
    }
    if (!isUuid(correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.calls.push({ userId, correlationId });
    this.failIfRequested();

    const found = this.membersByUserId.get(userId.toLowerCase());
    return found
      ? {
          memberId: found.memberId,
          userId: found.userId,
          fullName: found.fullName,
          status: found.status,
          roles: found.roles,
        }
      : null;
  }

  async findLinkedUserIds(
    userIds: string[],
    correlationId: string,
  ): Promise<string[]> {
    if (!userIds.every(isUuid) || !isUuid(correlationId)) {
      throw new Error('Invalid linked user lookup input');
    }
    this.linkedUserIdsCalls.push({ userIds: [...userIds], correlationId });
    this.failIfRequested();
    return [...new Set(userIds.filter((userId) => this.membersByUserId.has(userId.toLowerCase())))];
  }

  async validateMemberForEnrollment(
    input: ValidateMemberForEnrollmentInput,
  ): Promise<ValidateMemberForEnrollmentOutput> {
    if (
      !isUuid(input.memberId) ||
      !isUuid(input.correlationId) ||
      input.requiredRole !== 'STUDENT'
    ) {
      throw new Error('Invalid member validation input');
    }
    this.eligibilityCalls.push({ ...input });
    this.failIfRequested();

    const member = this.membersByMemberId.get(input.memberId.toLowerCase());
    return {
      exists: Boolean(member),
      isActive: member?.status === 'ACTIVE',
      hasRequiredRole: member?.roles.includes(input.requiredRole) ?? false,
      member: member
        ? {
            memberId: member.memberId,
            userId: member.userId,
            fullName: member.fullName,
            status: member.status,
            roles: member.roles,
          }
        : null,
    };
  }

  async validateStudentMembership(
    input: ValidateStudentMembershipInput,
  ): Promise<ValidateStudentMembershipOutput> {
    if (
      ![input.userId, input.targetStudentId, input.correlationId].every(
        isUuid,
      ) ||
      (input.memberId !== null && !isUuid(input.memberId))
    ) {
      throw new Error('Invalid membership validation input');
    }
    this.membershipCalls.push({ ...input });
    this.failIfRequested();

    const member = this.membersByUserId.get(input.userId.toLowerCase());
    const id = member?.memberId.toLowerCase();
    const isValid =
      member?.roles.includes('STUDENT') === true &&
      member.status === 'ACTIVE' &&
      id === input.memberId?.toLowerCase() &&
      id === input.targetStudentId.toLowerCase();
    return { isValid, resolvedMemberId: isValid ? member.memberId : null };
  }

  async getMemberContacts(
    input: GetMemberContactsInput,
  ): Promise<GetMemberContactsOutput> {
    if (
      input.memberIds.length < 1 ||
      input.memberIds.length > 100 ||
      new Set(input.memberIds.map((id) => id.toLowerCase())).size !==
        input.memberIds.length ||
      !input.memberIds.every(
        (id) => isUuid(id) && uuidVersion(id) === 7,
      ) ||
      !isUuid(input.correlationId)
    ) {
      throw new Error('Invalid member contacts input');
    }
    this.contactCalls.push(structuredClone(input));
    this.failIfRequested();

    const contacts = input.memberIds.flatMap((rawId) => {
      const contact = this.contactsById.get(rawId.toLowerCase());
      return contact
        ? [
            {
              memberId: contact.memberId,
              fullName: contact.fullName,
              email: contact.email,
              phone: contact.phone ?? '',
            },
          ]
        : [];
    });
    return { contacts };
  }

  async validateTeacherForAssignment(
    input: ValidateTeacherForAssignmentInput,
  ): Promise<ValidateTeacherForAssignmentOutput> {
    if (!isUuid(input.teacherId) || !isUuid(input.correlationId)) {
      throw new Error('Invalid teacher validation input');
    }
    this.teacherValidationCalls.push({ ...input });
    this.failIfRequested();

    const member = this.membersByMemberId.get(input.teacherId.toLowerCase());
    return {
      exists: Boolean(member),
      isActive: member?.status === 'ACTIVE',
      isTeacher: member?.roles.includes('TEACHER') ?? false,
      member: member
        ? {
            memberId: member.memberId,
            userId: member.userId,
            fullName: member.fullName,
            status: member.status,
            roles: member.roles,
          }
        : null,
    };
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  private failIfRequested(): void {
    if (!this.nextFailure) {
      return;
    }
    const failure = this.nextFailure;
    this.nextFailure = null;
    throw failure;
  }
}
