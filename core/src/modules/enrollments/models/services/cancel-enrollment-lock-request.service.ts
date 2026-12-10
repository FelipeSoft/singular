import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentCommandService } from './enrollment-command.service';
import { ensureOwner, lockRequestOutput, requireStudentActor, type EnrollmentLockActorInput, type EnrollmentLockRequestOutput } from './enrollment-lock-request.service';

export type CancelEnrollmentLockRequestInput = EnrollmentLockActorInput;

export class CancelEnrollmentLockRequestService {
  constructor(private readonly commands: EnrollmentCommandService) {}

  async execute(input: CancelEnrollmentLockRequestInput, transaction?: TransactionContext): Promise<EnrollmentLockRequestOutput> {
    const studentId = requireStudentActor(input);
    const { snapshot } = await this.commands.execute({ ...input, actorId: studentId }, {
      commandType: 'cancel-lock-request', primaryEvent: 'EnrollmentLockRequestCanceled',
      authorize: (enrollment) => ensureOwner(enrollment, studentId),
      update: (enrollment) => enrollment.cancelLockRequest(studentId),
    }, transaction);
    return lockRequestOutput(snapshot);
  }
}
