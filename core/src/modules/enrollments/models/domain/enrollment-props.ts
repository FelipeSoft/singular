import type { CreateEnrollmentInput } from './create-enrollment-input';
import type { EnrollmentStatus } from './enrollment-status';
import type { EnrollmentLockRequest } from './enrollment-lock-request';

export interface EnrollmentProps extends CreateEnrollmentInput {
  enrollmentId: string;
  status: EnrollmentStatus;
  statusReason: string | null;
  lockRequest: EnrollmentLockRequest | null;
  createdAt: Date;
  updatedAt: Date;
}
