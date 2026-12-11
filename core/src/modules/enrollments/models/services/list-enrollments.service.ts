import type { MemberContact, PeopleManagementEnrollmentContract } from '../../../people-management/facades/enrollment-member-contract';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { EnrollmentProps } from '../domain/enrollment-props';
import type { EnrollmentPageCriteria, EnrollmentRepository } from '../repositories/enrollment-repository';

export interface ListEnrollmentsInput extends EnrollmentPageCriteria {
  actorUserId: string;
  actorMemberId: string | null;
  actorRole: string;
  correlationId: string;
}

export interface ListEnrollmentsOutput {
  items: Array<EnrollmentProps & { student: MemberContact | null }>;
  page: number;
  limit: number;
  total: number;
}

export class ListEnrollmentsService {
  constructor(private readonly enrollmentRepository: EnrollmentRepository,
    private readonly peopleManagementFacade: Pick<PeopleManagementEnrollmentContract, 'getMemberContacts'>) {}

  async execute(input: ListEnrollmentsInput): Promise<ListEnrollmentsOutput> {
    const { actorRole, actorMemberId, actorUserId: _actorUserId, correlationId, ...criteria } = input;
    if (actorRole === 'STUDENT') {
      if (actorMemberId === null || (criteria.studentId !== undefined && criteria.studentId !== actorMemberId)) {
        throw HttpProblemError.forbidden('Students can only list their own enrollments.');
      }
      criteria.studentId = actorMemberId;
    } else if (actorRole === 'TEACHER' && criteria.lockRequestStatus !== undefined) {
      throw HttpProblemError.forbidden('Teachers cannot filter enrollments by lock request status.');
    } else if (!['TEACHER', 'ADMINISTRATIVE_STAFF', 'COORDINATOR'].includes(actorRole)) {
      throw HttpProblemError.forbidden('You do not have permission to list enrollments.');
    }

    const { items, total } = await this.enrollmentRepository.findPage(criteria);
    const memberIds = [...new Set(items.map((item) => item.studentId))];
    const contacts = new Map<string, MemberContact>();
    if (memberIds.length > 0) {
      try {
        const output = await this.peopleManagementFacade.getMemberContacts({ memberIds, correlationId });
        for (const contact of output.contacts) contacts.set(contact.memberId, contact);
      } catch (error) {
        throw new Error('Could not resolve enrollment student contacts', { cause: error });
      }
    }
    return {
      items: items.map((item) => ({
        ...item.toSnapshot(), student: contacts.get(item.studentId) ?? null, lockRequest: actorRole === 'TEACHER' ? null : item.lockRequest,
      })),
      page: criteria.page, limit: criteria.limit, total,
    };
  }
}
