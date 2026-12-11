import type { AttendanceTrackingEnrollmentContract } from '../../../attendance-tracking/facades/enrollment-attendance-contract';
import type { LessonsEnrollmentContract } from '../../../lessons/facades/enrollment-lessons-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentStatus } from '../domain/enrollment-status';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentCommandInput, EnrollmentCommandService } from './enrollment-command.service';

export interface ConcludeEnrollmentInput extends EnrollmentCommandInput {
  outcome: 'COMPLETED' | 'FAILED';
  actorMemberId?: string | null;
}
export interface ConcludeEnrollmentOutput {
  enrollmentId: string;
  status: EnrollmentStatus;
}

export class ConcludeEnrollmentService {
  constructor(private readonly commands: EnrollmentCommandService,
    private readonly lessonsFacade: LessonsEnrollmentContract,
    private readonly attendanceTrackingFacade: Pick<AttendanceTrackingEnrollmentContract, 'evaluateEnrollmentAttendanceClosure'>) {}

  async execute(input: ConcludeEnrollmentInput, transaction?: TransactionContext): Promise<ConcludeEnrollmentOutput> {
    const completed = input.outcome === 'COMPLETED';
    const { snapshot } = await this.commands.execute(input, {
      commandType: 'conclude', primaryEvent: completed ? 'EnrollmentCompleted' : 'EnrollmentFailed',
      update: async (enrollment) => {
        if (completed) enrollment.complete(input.actorMemberId);
        else enrollment.fail(input.actorMemberId);

        const { enrollmentId, studentId, classroomGroupId, subjectIds } = enrollment;
        const criteria = { enrollmentId, classroomGroupId, subjectIds, correlationId: input.correlationId };
        const lessons = await this.lessonsFacade.hasScheduledLessonsForEnrollment(criteria);
        if (lessons.hasScheduledLessons) throw EnrollmentsDomainError.closurePrerequisitesNotMet(['There are still SCHEDULED lessons in this enrollment.']);
        const attendance = await this.attendanceTrackingFacade.evaluateEnrollmentAttendanceClosure({ ...criteria, studentId });
        if (attendance.hasPendingAttendances) throw EnrollmentsDomainError.closurePrerequisitesNotMet(['There are still PENDING attendance records.']);
        if (completed && !attendance.meetsMinimumAttendance) {
          throw EnrollmentsDomainError.closurePrerequisitesNotMet(['The minimum attendance requirement was not met.']);
        }
      },
    }, transaction);
    return { enrollmentId: snapshot.enrollmentId, status: snapshot.status };
  }
}
