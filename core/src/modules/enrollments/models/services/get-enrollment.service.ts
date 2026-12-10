import type { PeopleManagementEnrollmentContract } from '../../../people-management/facades/enrollment-member-contract';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { EnrollmentProps } from '../domain/enrollment-props';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentRepository } from '../repositories/enrollment-repository';

export interface GetEnrollmentInput {
  enrollmentId: string;
  actorUserId: string;
  actorRole: string;
  actorMemberId: string | null;
  correlationId: string;
}

export interface GetEnrollmentOutput {
  enrollment: EnrollmentProps;
}

export class GetEnrollmentService {
  constructor(private readonly repository: EnrollmentRepository,
    private readonly peopleManagementFacade: Pick<PeopleManagementEnrollmentContract, 'validateStudentMembership'>) {}

  async execute(input: GetEnrollmentInput): Promise<GetEnrollmentOutput> {
    const enrollment = await this.repository.findById(input.enrollmentId);
    if (!enrollment) throw EnrollmentsDomainError.notFound(input.enrollmentId);
    if (input.actorRole === 'STUDENT') {
      const membership = await this.peopleManagementFacade.validateStudentMembership({
        userId: input.actorUserId, memberId: input.actorMemberId, targetStudentId: enrollment.studentId, correlationId: input.correlationId,
      });
      if (!membership.isValid || input.actorMemberId !== enrollment.studentId) {
        throw HttpProblemError.forbidden('You do not own this enrollment.');
      }
    } else if (!['TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'].includes(input.actorRole)) {
      throw HttpProblemError.forbidden('You do not have permission to read enrollments.');
    }
    const snapshot = enrollment.toSnapshot();
    return { enrollment: { ...snapshot, lockRequest: input.actorRole === 'TEACHER' ? null : snapshot.lockRequest } };
  }
}
