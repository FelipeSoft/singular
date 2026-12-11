import type { EnrollmentRepository } from '../models/repositories/enrollment-repository';
import type {
  EnrollmentsContract, GetEnrollmentSnapshotsForReportInput, GetEnrollmentSnapshotsForReportOutput,
  HasActiveEnrollmentsForClassroomInput, HasActiveEnrollmentsForClassroomOutput,
  HasActiveEnrollmentsForSubjectInput, HasActiveEnrollmentsForSubjectOutput,
  ListActiveStudentsForClassroomSubjectInput, ListActiveStudentsForClassroomSubjectOutput,
  ValidateActiveStudentEnrollmentInput, ValidateActiveStudentEnrollmentOutput,
} from './enrollments-contract';

export class EnrollmentsFacade implements EnrollmentsContract {
  constructor(private readonly repository: EnrollmentRepository) {}

  async listActiveStudentsForClassroomSubject(input: ListActiveStudentsForClassroomSubjectInput): Promise<ListActiveStudentsForClassroomSubjectOutput> {
    const enrollments = await this.repository.findActiveByClassroomAndSubject(input.classroomGroupId, input.subjectId);
    const activeStudentIds = [...new Set(enrollments.map((enrollment) => enrollment.studentId))];
    return { activeStudentIds, totalCount: activeStudentIds.length };
  }

  async validateActiveStudentEnrollment(input: ValidateActiveStudentEnrollmentInput): Promise<ValidateActiveStudentEnrollmentOutput> {
    const enrollment = await this.repository.findActiveEnrollment(input.studentId, input.classroomGroupId, input.subjectId ?? undefined);
    return { hasActiveEnrollment: enrollment !== null, enrollmentId: enrollment?.enrollmentId ?? null };
  }

  async hasActiveEnrollmentsForClassroom(input: HasActiveEnrollmentsForClassroomInput): Promise<HasActiveEnrollmentsForClassroomOutput> {
    const activeEnrollmentCount = await this.repository.countActiveInClassroom(input.classroomGroupId, input.subjectId);
    return { hasActiveEnrollments: activeEnrollmentCount > 0, activeEnrollmentCount };
  }

  async hasActiveEnrollmentsForSubject(input: HasActiveEnrollmentsForSubjectInput): Promise<HasActiveEnrollmentsForSubjectOutput> {
    const activeEnrollmentCount = await this.repository.countActiveOrPendingForSubject(input.courseId, input.subjectId);
    return { hasActiveEnrollments: activeEnrollmentCount > 0, activeEnrollmentCount };
  }

  async getEnrollmentSnapshotsForReport(input: GetEnrollmentSnapshotsForReportInput): Promise<GetEnrollmentSnapshotsForReportOutput> {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 250) throw new Error('limit must be an integer from 1 to 250');
    if (!Number.isSafeInteger(input.offset) || input.offset < 0) throw new Error('offset must be a nonnegative integer');
    const { items, total } = await this.repository.findReportPage(input);
    return { enrollments: items.map((item) => item.toSnapshot()), totalCount: total };
  }
}
