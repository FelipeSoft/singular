import type { AcademicCatalogClassroomEnrollmentContract } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentStatus } from '../domain/enrollment-status';
import { releaseEnrollmentSeat } from './classroom-enrollment.service';
import type { EnrollmentCommandInput, EnrollmentCommandService } from './enrollment-command.service';

export interface CancelEnrollmentInput extends EnrollmentCommandInput {
  reason: string;
  actorMemberId?: string | null;
}
export interface CancelEnrollmentOutput {
  enrollmentId: string;
  status: EnrollmentStatus;
  statusReason: string;
}

export class CancelEnrollmentService {
  constructor(private readonly commands: EnrollmentCommandService,
    private readonly academicCatalogFacade: Pick<AcademicCatalogClassroomEnrollmentContract, 'releaseClassroomSeat'>) {}

  async execute(input: CancelEnrollmentInput, transaction?: TransactionContext): Promise<CancelEnrollmentOutput> {
    let heldSeat = false;
    const { snapshot } = await this.commands.execute(input, {
      commandType: 'cancel', primaryEvent: 'EnrollmentCanceled',
      update: (enrollment) => {
        heldSeat = enrollment.status === 'ACTIVE';
        enrollment.cancel(input.reason, input.actorMemberId);
      },
      afterSave: async (enrollment, tx) => {
        if (heldSeat) await releaseEnrollmentSeat(this.academicCatalogFacade, enrollment, input, tx);
      },
    }, transaction);
    return { enrollmentId: snapshot.enrollmentId, status: snapshot.status, statusReason: snapshot.statusReason! };
  }
}
