import type { AcademicCatalogClassroomEnrollmentContract } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { EnrollmentStatus } from '../domain/enrollment-status';
import { releaseEnrollmentSeat } from './classroom-enrollment.service';
import type { EnrollmentCommandInput, EnrollmentCommandService } from './enrollment-command.service';

export interface LockEnrollmentInput extends Omit<EnrollmentCommandInput, 'actorId'> {
  actorUserId: string;
  actorRole: string;
  actorMemberId: string | null;
  reason?: string | null;
}

export interface LockEnrollmentOutput {
  enrollmentId: string;
  status: EnrollmentStatus;
  statusReason: string | null;
}

export class LockEnrollmentService {
  constructor(private readonly commands: EnrollmentCommandService,
    private readonly academicCatalogFacade: Pick<AcademicCatalogClassroomEnrollmentContract, 'releaseClassroomSeat'>) {}

  async execute(input: LockEnrollmentInput, transaction?: TransactionContext): Promise<LockEnrollmentOutput> {
    if (input.actorRole !== 'ADMINISTRATIVE_STAFF' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to lock enrollments.');
    }
    const command = { ...input, actorId: input.actorMemberId ?? input.actorUserId };
    const { snapshot } = await this.commands.execute(command, {
      commandType: 'lock', primaryEvent: 'EnrollmentLocked',
      update: (enrollment) => enrollment.lock(input.reason, input.actorMemberId),
      afterSave: (enrollment, tx) => releaseEnrollmentSeat(this.academicCatalogFacade, enrollment, command, tx),
    }, transaction);
    return { enrollmentId: snapshot.enrollmentId, status: snapshot.status, statusReason: snapshot.statusReason };
  }
}
