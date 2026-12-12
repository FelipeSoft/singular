import { HttpProblemError } from '../../../../shared/http/problem';
import type { Enrollment } from '../domain/enrollment';
import type { EnrollmentLockRequest } from '../domain/enrollment-lock-request';
import type { EnrollmentProps } from '../domain/enrollment-props';
import type { EnrollmentStatus } from '../domain/enrollment-status';
import type { EnrollmentCommandInput } from './enrollment-command.service';

export interface EnrollmentLockActorInput extends Omit<EnrollmentCommandInput, 'actorId'> {
  actorUserId: string;
  actorRole: string;
  actorMemberId: string | null;
}

export interface EnrollmentLockRequestOutput {
  enrollmentId: string;
  status: EnrollmentStatus;
  statusReason: string | null;
  lockRequest: EnrollmentLockRequest;
}

export function requireStudentActor(input: EnrollmentLockActorInput): string {
  if (input.actorRole !== 'STUDENT' || input.actorMemberId === null) {
    throw HttpProblemError.forbidden('Only the enrolled student can manage this lock request.');
  }
  return input.actorMemberId;
}

/**
 * Secretaria ou coordenação decidem o pedido. Conta sem `Member` vinculado (ex.: coordenador root)
 * também decide: `decidedById` fica `null` e a auditoria registra o usuário, como no trancamento direto.
 */
export function requireDecisionActor(input: EnrollmentLockActorInput): { decidedById: string | null; actorId: string } {
  if (input.actorRole !== 'COORDINATOR' && input.actorRole !== 'ADMINISTRATIVE_STAFF') {
    throw HttpProblemError.forbidden('You do not have permission to decide lock requests.');
  }
  return { decidedById: input.actorMemberId, actorId: input.actorMemberId ?? input.actorUserId };
}

export function ensureOwner(enrollment: Enrollment, memberId: string): void {
  if (enrollment.studentId !== memberId) throw HttpProblemError.forbidden('You do not own this enrollment.');
}

export function lockRequestOutput(snapshot: EnrollmentProps): EnrollmentLockRequestOutput {
  if (!snapshot.lockRequest) throw new Error('Missing lock request after operation');
  return { enrollmentId: snapshot.enrollmentId, status: snapshot.status, statusReason: snapshot.statusReason, lockRequest: snapshot.lockRequest };
}
