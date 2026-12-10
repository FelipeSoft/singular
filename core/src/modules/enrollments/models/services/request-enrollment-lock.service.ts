import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentCommandService } from './enrollment-command.service';
import { ensureOwner, lockRequestOutput, requireStudentActor, type EnrollmentLockActorInput, type EnrollmentLockRequestOutput } from './enrollment-lock-request.service';

export interface RequestEnrollmentLockInput extends EnrollmentLockActorInput {
  reason: string;
}

export class RequestEnrollmentLockService {
  constructor(private readonly commands: EnrollmentCommandService) {}

  async execute(input: RequestEnrollmentLockInput, transaction?: TransactionContext): Promise<EnrollmentLockRequestOutput> {
    const studentId = requireStudentActor(input);
    const { snapshot } = await this.commands.execute({ ...input, actorId: studentId }, {
      commandType: 'request-lock', primaryEvent: 'EnrollmentLockRequested', replayCurrent: true,
      authorize: (enrollment) => ensureOwner(enrollment, studentId),
      update: (enrollment) => enrollment.requestLock(input.reason, new Date()),
    }, transaction);
    return lockRequestOutput(snapshot);
  }
}
