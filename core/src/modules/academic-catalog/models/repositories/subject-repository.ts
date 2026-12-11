import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Subject } from '../domain/subject';

export interface SubjectRepository {
  findById(subjectId: string): Promise<Subject | null>;
  findByCourseId(courseId: string): Promise<Subject[]>;
  findByCourseIdAndName(courseId: string, name: string): Promise<Subject | null>;
  withTransaction(transaction: TransactionContext): SubjectRepository;
}