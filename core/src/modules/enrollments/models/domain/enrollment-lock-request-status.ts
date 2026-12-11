export const EnrollmentLockRequestStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELED: 'CANCELED',
} as const;

export type EnrollmentLockRequestStatus = (typeof EnrollmentLockRequestStatus)[keyof typeof EnrollmentLockRequestStatus];
