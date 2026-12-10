import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentCommandService } from './enrollment-command.service';
import { lockRequestOutput, requireDecisionActor, type EnrollmentLockActorInput, type EnrollmentLockRequestOutput } from './enrollment-lock-request.service';

export interface RejectEnrollmentLockRequestInput extends EnrollmentLockActorInput {
  response: string;
}

export class RejectEnrollmentLockRequestService {
  constructor(private readonly commands: EnrollmentCommandService) {}

  async execute(input: RejectEnrollmentLockRequestInput, transaction?: TransactionContext): Promise<EnrollmentLockRequestOutput> {
    const decidedById = requireDecisionActor(input);
    const { snapshot } = await this.commands.execute({ ...input, actorId: decidedById }, {
      commandType: 'reject-lock-request', primaryEvent: 'EnrollmentLockRequestRejected',
      update: (enrollment) => enrollment.rejectLockRequest(decidedById, input.response),
    }, transaction);
    return lockRequestOutput(snapshot);
  }
}
