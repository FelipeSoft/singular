import { validate as isUuid, version as uuidVersion } from 'uuid';
import type {
  GetMemberContactsInput, GetMemberContactsOutput, MemberContact, PeopleManagementEnrollmentContract, ValidateMemberForEnrollmentInput,
  ValidateMemberForEnrollmentOutput, ValidateStudentMembershipInput, ValidateStudentMembershipOutput,
} from '../modules/people-management/facades/enrollment-member-contract';
import type { MemberSummary, PeopleManagementMemberLookup } from '../modules/people-management/facades/member-lookup-contract';

type EnrollmentMember = NonNullable<ValidateMemberForEnrollmentOutput['member']>;
type ContactFields = { email: string; phoneCountryCode: string; phoneAreaCode: string; phoneNumber: string };

function formatPhone(countryCode: string, areaCode: string, number: string): string {
  const prefix = `+${countryCode} (${areaCode})`;
  if (number.length === 9) return `${prefix} ${number[0]} ${number.slice(1, 5)}-${number.slice(5)}`;
  if (number.length === 8) return `${prefix} ${number.slice(0, 4)}-${number.slice(4)}`;
  return `${prefix} ${number}`;
}

export class StubPeopleManagementFacade implements PeopleManagementMemberLookup, PeopleManagementEnrollmentContract {
  readonly calls: Array<{ userId: string; correlationId: string }> = [];
  readonly eligibilityCalls: ValidateMemberForEnrollmentInput[] = [];
  readonly membershipCalls: ValidateStudentMembershipInput[] = [];
  readonly contactCalls: GetMemberContactsInput[] = [];
  private readonly membersByUserId = new Map<string, MemberSummary>();
  private readonly membersById = new Map<string, EnrollmentMember>();
  private readonly contactsById = new Map<string, MemberContact>();
  private nextFailure: Error | null = null;

<<<<<<< HEAD
  seedMember(member: MemberSummary): this {
    if (member.userId === null) throw new Error('A member lookup seed requires a linked userId');
    const key = member.userId.toLowerCase();
    if (this.membersByUserId.has(key)) {
      throw new Error(`A member is already linked to userId ${member.userId}`);
=======
  seedMember(member: EnrollmentMember, contact?: ContactFields): this {
    if (member.userId !== null) {
      const userId = member.userId.toLowerCase();
      if (this.membersByUserId.has(userId)) throw new Error(`A member is already linked to userId ${member.userId}`);
      this.membersByUserId.set(userId, { ...member, userId: member.userId });
    }
    this.membersById.set(member.memberId.toLowerCase(), { ...member });
    if (contact) {
      this.contactsById.set(member.memberId.toLowerCase(), {
        memberId: member.memberId, fullName: member.fullName, email: contact.email,
        phone: formatPhone(contact.phoneCountryCode, contact.phoneAreaCode, contact.phoneNumber),
      });
>>>>>>> 6209c5ea817e9173429e5289248717233c88e784
    }
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async findMemberByUserId(userId: string, correlationId: string): Promise<MemberSummary | null> {
    if (!isUuid(userId)) throw new Error('Invalid userId: expected a UUID');
    if (!isUuid(correlationId)) throw new Error('Invalid correlationId: expected a UUID');
    this.calls.push({ userId, correlationId });
    this.failIfRequested();
    const found = this.membersByUserId.get(userId.toLowerCase());
    return found ? { ...found } : null;
  }

  async validateMemberForEnrollment(input: ValidateMemberForEnrollmentInput): Promise<ValidateMemberForEnrollmentOutput> {
    if (!isUuid(input.memberId) || !isUuid(input.correlationId) || input.requiredRole !== 'STUDENT') {
      throw new Error('Invalid member validation input');
    }
    this.eligibilityCalls.push({ ...input });
    this.failIfRequested();
    const member = this.membersById.get(input.memberId.toLowerCase());
    return { exists: Boolean(member), isActive: member?.status === 'ACTIVE', hasRequiredRole: member?.role === input.requiredRole,
      member: member ? { ...member } : null };
  }

  async validateStudentMembership(input: ValidateStudentMembershipInput): Promise<ValidateStudentMembershipOutput> {
    if (![input.userId, input.targetStudentId, input.correlationId].every(isUuid) || (input.memberId !== null && !isUuid(input.memberId))) {
      throw new Error('Invalid membership validation input');
    }
    this.membershipCalls.push({ ...input });
    this.failIfRequested();
    const member = this.membersByUserId.get(input.userId.toLowerCase());
    const id = member?.memberId.toLowerCase();
    const isValid = member?.role === 'STUDENT' && member.status === 'ACTIVE'
      && id === input.memberId?.toLowerCase() && id === input.targetStudentId.toLowerCase();
    return { isValid, resolvedMemberId: isValid ? member.memberId : null };
  }

  async getMemberContacts(input: GetMemberContactsInput): Promise<GetMemberContactsOutput> {
    const ids = input.memberIds.map((id) => id.toLowerCase());
    if (ids.length < 1 || ids.length > 100 || new Set(ids).size !== ids.length
      || !ids.every((id) => isUuid(id) && uuidVersion(id) === 7) || !isUuid(input.correlationId)) {
      throw new Error('Invalid member contacts input');
    }
    this.contactCalls.push(structuredClone(input));
    this.failIfRequested();
    const contacts = ids.flatMap((id) => {
      const contact = this.contactsById.get(id);
      return contact ? [{ ...contact }] : [];
    });
    return { contacts };
  }

  private failIfRequested(): void {
    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }
  }
}
