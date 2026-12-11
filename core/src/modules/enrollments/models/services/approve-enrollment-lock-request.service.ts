import type { AcademicCatalogClassroomEnrollmentContract } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { releaseEnrollmentSeat } from './classroom-enrollment.service';
import type { EnrollmentCommandService } from './enrollment-command.service';
import { lockRequestOutput, requireDecisionActor, type EnrollmentLockActorInput, type EnrollmentLockRequestOutput } from './enrollment-lock-request.service';

export interface ApproveEnrollmentLockRequestInput extends EnrollmentLockActorInput {
  response?: string | null;
}

export class ApproveEnrollmentLockRequestService {
  constructor(private readonly commands: EnrollmentCommandService,
    private readonly academicCatalogFacade: Pick<AcademicCatalogClassroomEnrollmentContract, 'releaseClassroomSeat'>) {}

  async execute(input: ApproveEnrollmentLockRequestInput, transaction?: TransactionContext): Promise<EnrollmentLockRequestOutput> {
    const decidedById = requireDecisionActor(input);
    const command = { ...input, actorId: decidedById };
    const { snapshot } = await this.commands.execute(command, {
      commandType: 'approve-lock-request', primaryEvent: 'EnrollmentLockRequestApproved',
      update: (enrollment) => enrollment.approveLockRequest(decidedById, input.response),
      afterSave: (enrollment, tx) => releaseEnrollmentSeat(this.academicCatalogFacade, enrollment, command, tx),
    }, transaction);
    return lockRequestOutput(snapshot);
  }
}
