import type { EnrollmentStatus } from './enrollment-status';

export type EnrollmentEventType =
  | 'EnrollmentCreated'
  | 'EnrollmentActivated'
  | 'EnrollmentLocked'
  | 'EnrollmentCanceled'
  | 'EnrollmentCompleted'
  | 'EnrollmentFailed'
  | 'EnrollmentSubjectAdded'
  | 'EnrollmentSubjectRemoved'
  | 'EnrollmentSubjectsUpdated'
  | 'EnrollmentLockRequested'
  | 'EnrollmentLockRequestCanceled'
  | 'EnrollmentLockRequestApproved'
  | 'EnrollmentLockRequestRejected';

export interface EnrollmentEvent {
  type: EnrollmentEventType;
  previousStatus: EnrollmentStatus | null;
  newStatus: EnrollmentStatus;
  reason: string | null;
}
