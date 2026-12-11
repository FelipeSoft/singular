import { validate as isUuid, version as uuidVersion } from 'uuid';
import type {
  GetMemberContactsInput, GetMemberContactsOutput, MemberContact, PeopleManagementEnrollmentContract, ValidateMemberForEnrollmentInput,
  ValidateMemberForEnrollmentOutput, ValidateStudentMembershipInput, ValidateStudentMembershipOutput,
} from '../modules/people-management/facades/enrollment-member-contract';
import type { MemberSummary, PeopleManagementMemberLookup } from '../modules/people-management/facades/member-lookup-contract';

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

export type SeededMemberInput = MemberSummary & {
  email?: string;
  phone?: string | null;
};

interface StoredMemberRecord extends MemberSummary {
  email: string;
  phone: string | null;
}

/**
 * TODO(step5): substituir pela `PeopleManagementFacade` real quando o slice People Management existir.
 *
 * Stub ESTRITO (regra 1.2.2 de `04`): não aceita tudo. Valida a entrada como a Facade real faria,
 * só devolve membros semeados, devolve cópias, registra chamadas e permite injetar falha.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatMemberPhone(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) {
    return null;
  }

  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) {
    return null;
  }

  // Já formatado no padrão esperado
  if (/^\+\d+\s\(\d+\)\s/.test(rawPhone.trim())) {
    return rawPhone.trim();
  }

  // Padrão brasileiro com DDI 55 + DDD (2 dígitos) + número (8 ou 9 dígitos)
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    const ddi = digits.slice(0, 2);
    const ddd = digits.slice(2, 4);
    const subscriber = digits.slice(4);

    if (subscriber.length === 9) {
      return `+${ddi} (${ddd}) ${subscriber[0]} ${subscriber.slice(1, 5)}-${subscriber.slice(5)}`;
    }
    return `+${ddi} (${ddd}) ${subscriber.slice(0, 4)}-${subscriber.slice(4)}`;
  }

  // Fallback genérico: +DDI (DDD) <dígitos>
  if (digits.length > 4) {
    const ddi = digits.slice(0, 2);
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    return `+${ddi} (${ddd}) ${rest}`;
  }

  return rawPhone;
}

export class StubPeopleManagementFacade implements PeopleManagementMemberLookup {
  readonly calls: Array<{ userId: string; correlationId: string }> = [];
  readonly contactCalls: Array<{ memberIds: string[]; correlationId: string }> = [];
  private readonly membersByUserId = new Map<string, StoredMemberRecord>();
  private readonly membersByMemberId = new Map<string, StoredMemberRecord>();
  private nextFailure: Error | null = null;

  seedMember(member: SeededMemberInput): this {
    const userKey = member.userId.toLowerCase();
    const memberKey = member.memberId.toLowerCase();

    if (this.membersByUserId.has(userKey)) {
      throw new Error(`A member is already linked to userId ${member.userId}`);
    }
    if (this.membersByMemberId.has(memberKey)) {
      throw new Error(`A member is already registered with memberId ${member.memberId}`);
    }

    const stored: StoredMemberRecord = {
      ...member,
      email: member.email ?? `${member.memberId.slice(0, 8)}@singular.test`,
      phone: formatMemberPhone(member.phone),
    };

    this.membersByUserId.set(userKey, stored);
    this.membersByMemberId.set(memberKey, stored);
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
        }
        return this;
      }

      failNextCallWith(error: Error): this {
        this.nextFailure = error;
        return this;
      }

      async findMemberByUserId(userId: string, correlationId: string): Promise<MemberSummary | null> {
        if (typeof userId !== 'string' || !UUID.test(userId)) {
          throw new Error('Invalid userId: expected a UUID');
        }
        if (typeof correlationId !== 'string' || !UUID.test(correlationId)) {
          throw new Error('Invalid correlationId: expected a UUID');
        }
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
        return {
          exists: Boolean(member), isActive: member?.status === 'ACTIVE', hasRequiredRole: member?.role === input.requiredRole,
          member: member ? { ...member } : null
        };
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

        const found = this.membersByUserId.get(userId.toLowerCase());
        if (!found) {
          return null;
        }

        return {
          memberId: found.memberId,
          userId: found.userId,
          fullName: found.fullName,
          status: found.status,
          role: found.role,
        };
      }

      async getMemberContacts(input: GetMemberContactsInput): Promise<MemberContact[]> {
        if (!input || !Array.isArray(input.memberIds)) {
          throw new Error('Invalid memberIds: expected an array of UUIDs');
        }
        if (input.memberIds.length === 0) {
          throw new Error('Invalid memberIds: expected at least 1 memberId');
        }
        if (input.memberIds.length > 100) {
          throw new Error('Invalid memberIds: expected at most 100 memberIds');
        }
        for (const id of input.memberIds) {
          if (typeof id !== 'string' || !UUID.test(id)) {
            throw new Error(`Invalid memberId '${String(id)}': expected a UUID`);
          }
        }
        if (typeof input.correlationId !== 'string' || !UUID.test(input.correlationId)) {
          throw new Error('Invalid correlationId: expected a UUID');
        }

        this.contactCalls.push({
          memberIds: [...input.memberIds],
          correlationId: input.correlationId,
        });

        if (this.nextFailure) {
          const failure = this.nextFailure;
          this.nextFailure = null;
          throw failure;
        }

        const seen = new Set<string>();
        const results: MemberContact[] = [];

        for (const rawId of input.memberIds) {
          const key = rawId.toLowerCase();
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);

          const found = this.membersByMemberId.get(key);
          if (found) {
            results.push({
              memberId: found.memberId,
              fullName: found.fullName,
              email: found.email,
              phone: found.phone,
            });
          }
        }

        return results;
      }
    }
  }
}