import type { AcademicCatalogClassroomEnrollmentContract } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { AttendanceTrackingEnrollmentContract } from '../../../attendance-tracking/facades/enrollment-attendance-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentsQueryFacade } from '../../facades/enrollments-query-facade';
import type { Enrollment } from '../domain/enrollment';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentEventType } from '../domain/enrollment-event';
import type { EnrollmentCommand } from '../repositories/enrollment-repository';
import { validateEnrollmentSelection } from './classroom-enrollment.service';
import type { EnrollmentCommandInput, EnrollmentCommandService } from './enrollment-command.service';

export interface UpdateEnrollmentSubjectsInput extends EnrollmentCommandInput {
  subjectIds: string[];
}

export interface EnrollmentSubjectsOutput {
  enrollmentId: string;
  subjectIds: string[];
}

type SubjectCommand = Extract<EnrollmentCommand, 'update-subjects' | 'add-subject' | 'remove-subject'>;
const subjectEvents: Record<SubjectCommand, EnrollmentEventType> = {
  'update-subjects': 'EnrollmentSubjectsUpdated',
  'add-subject': 'EnrollmentSubjectAdded',
  'remove-subject': 'EnrollmentSubjectRemoved',
};

export class UpdateEnrollmentSubjectsService {
  constructor(private readonly commands: EnrollmentCommandService,
    private readonly query: EnrollmentsQueryFacade,
    private readonly academicCatalogFacade: Pick<AcademicCatalogClassroomEnrollmentContract, 'validateEnrollmentSelection' | 'getTermMinimumRequirements'>,
    private readonly attendanceTrackingFacade: Pick<AttendanceTrackingEnrollmentContract, 'synchronizeEnrollmentSubjects'>) {}

  execute(input: UpdateEnrollmentSubjectsInput, transaction?: TransactionContext): Promise<EnrollmentSubjectsOutput> {
    return this.change(input, 'update-subjects', (enrollment) => enrollment.replaceSubjects(input.subjectIds), transaction);
  }

  async change(
    input: EnrollmentCommandInput,
    commandType: SubjectCommand,
    change: (enrollment: Enrollment) => void,
    transaction?: TransactionContext,
  ): Promise<EnrollmentSubjectsOutput> {
    let before: string[] = [];
    let changed = false;
    const { snapshot } = await this.commands.execute(input, {
      commandType, primaryEvent: subjectEvents[commandType],
      update: async (enrollment, tx) => {
        before = enrollment.subjectIds;
        change(enrollment);
        const after = enrollment.subjectIds;
        const added = after.filter((id) => !before.includes(id));
        const removed = before.some((id) => !after.includes(id));
        changed = added.length > 0 || removed;
        const { studentId, courseId, classroomGroupId, sortKey } = enrollment;
        const { correlationId } = input;
        if (added.length > 0) {
          const completedSubjectIds = await this.query.getCompletedSubjectIdsForStudent(studentId, correlationId, tx);
          await validateEnrollmentSelection(this.academicCatalogFacade, {
            studentId, courseId, classroomGroupId, sortKey, correlationId, subjectIds: added, completedSubjectIds,
            existingSubjectIds: after.filter((id) => !added.includes(id)),
          });
        }
        if (removed) {
          await this.validateMinimums(enrollment, correlationId);
        }
      },
      afterSave: async (enrollment, tx) => {
        if (enrollment.status !== 'ACTIVE' || !changed) return;
        await this.attendanceTrackingFacade.synchronizeEnrollmentSubjects({
          enrollmentId: enrollment.enrollmentId, studentId: enrollment.studentId, classroomGroupId: enrollment.classroomGroupId,
          previousSubjectIds: before, subjectIds: enrollment.subjectIds, idempotencyKey: input.idempotencyKey,
          correlationId: input.correlationId,
        }, tx);
      },
    }, transaction);
    return { enrollmentId: snapshot.enrollmentId, subjectIds: snapshot.subjectIds };
  }

  private async validateMinimums(enrollment: Enrollment, correlationId: string): Promise<void> {
    const { courseId, classroomGroupId, sortKey, subjectIds } = enrollment;
    const requirements = await this.academicCatalogFacade.getTermMinimumRequirements({ courseId, classroomGroupId, sortKey, correlationId });
    if (requirements.minSubjects !== null && subjectIds.length < requirements.minSubjects) {
      throw EnrollmentsDomainError.subjectsValidationFailed(['The minimum number of subjects would not be met.']);
    }
    if (requirements.minCredits === null) return;
    const credits = subjectIds.map((id) => requirements.creditsBySubjectId?.[id]);
    if (credits.some((value) => value === undefined || !Number.isFinite(value) || value < 0)) {
      throw new Error('Academic Catalog did not return credits for every selected subject');
    }
    if (credits.reduce<number>((total, value) => total + value!, 0) < requirements.minCredits) {
      throw EnrollmentsDomainError.subjectsValidationFailed(['The minimum number of credits would not be met.']);
    }
  }
}
