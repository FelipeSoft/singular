import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentCommandInput } from './enrollment-command.service';
import type { EnrollmentSubjectsOutput, UpdateEnrollmentSubjectsService } from './update-enrollment-subjects.service';

export interface AddEnrollmentSubjectInput extends EnrollmentCommandInput {
  subjectId: string;
}

export class AddEnrollmentSubjectService {
  constructor(private readonly subjects: UpdateEnrollmentSubjectsService) {}

  execute(input: AddEnrollmentSubjectInput, transaction?: TransactionContext): Promise<EnrollmentSubjectsOutput> {
    return this.subjects.change(input, 'add-subject', (enrollment) => enrollment.addSubject(input.subjectId), transaction);
  }
}
