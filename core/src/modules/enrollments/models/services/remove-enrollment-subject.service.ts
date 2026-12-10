import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentCommandInput } from './enrollment-command.service';
import type { EnrollmentSubjectsOutput, UpdateEnrollmentSubjectsService } from './update-enrollment-subjects.service';

export interface RemoveEnrollmentSubjectInput extends EnrollmentCommandInput {
  subjectId: string;
}

export class RemoveEnrollmentSubjectService {
  constructor(private readonly subjects: UpdateEnrollmentSubjectsService) {}

  execute(input: RemoveEnrollmentSubjectInput, transaction?: TransactionContext): Promise<EnrollmentSubjectsOutput> {
    return this.subjects.change(input, 'remove-subject', (enrollment) => enrollment.removeSubject(input.subjectId), transaction);
  }
}
