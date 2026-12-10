import type { TransactionContext } from '../../../shared/transaction-context';
import type { EnrollmentProps } from '../models/domain/enrollment-props';
import type { EnrollmentStatus } from '../models/domain/enrollment-status';
import type { EnrollmentRepository } from '../models/repositories/enrollment-repository';

export interface CheckDuplicateEnrollmentInTermInput {
  studentId: string;
  classroomGroupId: string;
  sortKey: number;
  correlationId: string;
}

export interface CheckDuplicateEnrollmentInTermOutput {
  hasDuplicate: boolean;
  existingEnrollmentId: string | null;
  existingStatus: EnrollmentStatus | null;
}

export class EnrollmentsQueryFacade {
  constructor(private readonly repository: EnrollmentRepository) {}

  async checkDuplicateEnrollmentInTerm(input: CheckDuplicateEnrollmentInTermInput, transaction?: TransactionContext): Promise<CheckDuplicateEnrollmentInTermOutput> {
    const existing = await this.repository.findActiveOrPendingByStudentAndTerm(input.studentId, input.classroomGroupId, input.sortKey, transaction);
    return {
      hasDuplicate: existing !== null, existingEnrollmentId: existing?.enrollmentId ?? null, existingStatus: existing?.status ?? null,
    };
  }

  async findEnrollmentByIdempotencyKey(idempotencyKey: string, _correlationId: string, transaction?: TransactionContext): Promise<EnrollmentProps | null> {
    const enrollment = await this.repository.findByIdempotencyKey(idempotencyKey, transaction);
    return enrollment?.toSnapshot() ?? null;
  }

  getCompletedSubjectIdsForStudent(studentId: string, _correlationId: string, transaction?: TransactionContext): Promise<string[]> {
    return this.repository.findCompletedSubjectIdsByStudent(studentId, transaction);
  }
}
