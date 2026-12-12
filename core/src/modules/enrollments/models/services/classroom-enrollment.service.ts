import type { AcademicCatalogClassroomEnrollmentContract, ValidateEnrollmentSelectionInput } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Enrollment } from '../domain/enrollment';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentCommandInput } from './enrollment-command.service';

export async function validateEnrollmentSelection(
  catalog: Pick<AcademicCatalogClassroomEnrollmentContract, 'validateEnrollmentSelection'>,
  input: ValidateEnrollmentSelectionInput,
): Promise<void> {
  const selection = await catalog.validateEnrollmentSelection(input);
  if (selection.isValid) return;
  switch (selection.failure) {
    case 'COURSE_NOT_FOUND':
      throw EnrollmentsDomainError.resourceNotFound('COURSE', input.courseId);
    case 'CLASSROOM_GROUP_NOT_FOUND':
      throw EnrollmentsDomainError.resourceNotFound('CLASSROOM_GROUP', input.classroomGroupId);
    case 'UNAVAILABLE':
      throw EnrollmentsDomainError.classroomOrCourseUnavailable(input.classroomGroupId);
    case 'INVALID_SUBJECTS':
      throw EnrollmentsDomainError.subjectsValidationFailed(selection.reasons, selection.issues);
    default:
      throw new Error('Missing failure classification for enrollment selection');
  }
}

function throwSeatError(error: unknown, classroomGroupId: string): never {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    switch (error.code) {
      case 'ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT':
        throw EnrollmentsDomainError.optimisticLockConflict(classroomGroupId);
      case 'ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID':
      case 'ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND':
        throw EnrollmentsDomainError.classroomOrCourseUnavailable(classroomGroupId);
    }
  }
  throw error;
}

export async function reserveEnrollmentSeat(
  catalog: Pick<AcademicCatalogClassroomEnrollmentContract, 'getClassroomSeatState' | 'reserveClassroomSeat'>,
  enrollment: Enrollment, input: EnrollmentCommandInput, transaction: TransactionContext, allowInProgress = false,
): Promise<number> {
  const { classroomGroupId, enrollmentId } = enrollment;
  const { correlationId, idempotencyKey } = input;
  const state = await catalog.getClassroomSeatState({ classroomGroupId, correlationId });
  if (state.classroomVersion === null || state.availableSeats === null || state.availableSeats < 1
    || (state.classroomStatus !== 'OPEN' && !(allowInProgress && state.classroomStatus === 'IN_PROGRESS'))) {
    throw EnrollmentsDomainError.classroomOrCourseUnavailable(classroomGroupId);
  }
  try {
    const reserved = await catalog.reserveClassroomSeat({ classroomGroupId, enrollmentId, correlationId, idempotencyKey,
      expectedVersion: state.classroomVersion, ...(allowInProgress ? { allowInProgress } : {}) }, transaction);
    return reserved.classroomVersion;
  } catch (error) {
    throwSeatError(error, classroomGroupId);
  }
}

export async function releaseEnrollmentSeat(
  catalog: Pick<AcademicCatalogClassroomEnrollmentContract, 'releaseClassroomSeat'>,
  enrollment: Enrollment, input: EnrollmentCommandInput, transaction: TransactionContext,
): Promise<void> {
  const { classroomGroupId, enrollmentId } = enrollment;
  const { correlationId, idempotencyKey } = input;
  try {
    await catalog.releaseClassroomSeat({ classroomGroupId, enrollmentId, correlationId, idempotencyKey }, transaction);
  } catch (error) {
    throwSeatError(error, classroomGroupId);
  }
}
