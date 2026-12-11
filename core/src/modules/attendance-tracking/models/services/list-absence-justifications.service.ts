import { HttpProblemError } from '../../../../shared/http/problem.js';
import {
  AbsenceJustificationSummary,
  AttendanceQueryFacade,
} from '../../facades/attendance-query-facade.js';
import { AbsenceJustificationStatus } from '../domain/absence-justification.js';
import {
  MemberContactDto,
  PeopleManagementContactsContract,
} from './get-student-attendance-summary.service.js';

export interface ListAbsenceJustificationsInput {
  page: number;
  limit: number;
  status?: AbsenceJustificationStatus;
  memberId?: string;
  lessonId?: string;
  actorUserId: string;
  actorMemberId: string | null;
  actorRole: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
  correlationId: string;
}

export type AbsenceJustificationListItem = AbsenceJustificationSummary & {
  student: MemberContactDto | null;
};

export interface ListAbsenceJustificationsOutput {
  items: AbsenceJustificationListItem[];
  page: number;
  limit: number;
  total: number;
}

export class ListAbsenceJustificationsService {
  private readonly attendanceQueryFacade: AttendanceQueryFacade;
  private readonly peopleManagementFacade: PeopleManagementContactsContract;

  public constructor(params: {
    attendanceQueryFacade: AttendanceQueryFacade;
    peopleManagementFacade: PeopleManagementContactsContract;
  }) {
    this.attendanceQueryFacade = params.attendanceQueryFacade;
    this.peopleManagementFacade = params.peopleManagementFacade;
  }

  public async execute(
    input: ListAbsenceJustificationsInput,
  ): Promise<ListAbsenceJustificationsOutput> {
    if (input.actorRole === 'TEACHER') {
      throw new HttpProblemError(
        403,
        'FORBIDDEN',
        'Forbidden',
        'You do not have permission to view these absence justifications.',
      );
    }

    let effectiveMemberId = input.memberId;

    if (input.actorRole === 'STUDENT') {
      if (!input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to view these absence justifications.',
        );
      }

      if (input.memberId && input.memberId !== input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to view these absence justifications.',
        );
      }

      effectiveMemberId = input.actorMemberId;
    }

    const pageResult = await this.attendanceQueryFacade.findJustificationPage({
      page: input.page,
      limit: input.limit,
      ...(input.status !== undefined && { status: input.status }),
      ...(effectiveMemberId !== undefined && { memberId: effectiveMemberId }),
      ...(input.lessonId !== undefined && { lessonId: input.lessonId }),
      correlationId: input.correlationId,
    });

    const distinctMemberIds = Array.from(new Set(pageResult.items.map((item) => item.memberId)));
    const contactByMemberId = new Map<string, MemberContactDto>();

    if (distinctMemberIds.length > 0) {
      const contacts = await this.peopleManagementFacade.getMemberContacts({
        memberIds: distinctMemberIds,
        correlationId: input.correlationId,
      });
      for (const contact of contacts.contacts) {
        contactByMemberId.set(contact.memberId, contact);
      }
    }

    return {
      items: pageResult.items.map((item) => ({
        ...item,
        student: contactByMemberId.get(item.memberId) ?? null,
      })),
      page: input.page,
      limit: input.limit,
      total: pageResult.total,
    };
  }
}