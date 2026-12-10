import type { EnrollmentLockRequestStatus } from './enrollment-lock-request-status';

export interface EnrollmentLockRequest {
  status: EnrollmentLockRequestStatus;
  reason: string;
  response: string | null;
  requestedAt: Date;
  decidedAt: Date | null;
  decidedById: string | null;
}
