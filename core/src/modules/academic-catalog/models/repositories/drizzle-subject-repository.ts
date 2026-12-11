import { and, asc, eq, ilike } from 'drizzle-orm';
import {
  unwrapTransactionContext,
  type DrizzleDatabase,
} from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { Subject, type SubjectProps } from '../domain/subject';
import type { SubjectRepository } from './subject-repository';
import { subjects, type SubjectRow } from './schema';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toSubjectProps(row: SubjectRow): SubjectProps {
  return {
    subjectId: row.subjectId,
    courseId: row.courseId,
    name: row.name,
    workloadHours: row.workloadHours,
    credits: row.credits,
    sortKey: row.sortKey,
    prerequisiteSubjectIds: [...row.prerequisiteSubjectIds],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleORMSubjectRepository implements SubjectRepository {
  constructor(private readonly db: DrizzleDatabase) {}

  async findById(subjectId: string): Promise<Subject | null> {
    if (!UUID_PATTERN.test(subjectId)) return null;
    const [row] = await this.db
      .select()
      .from(subjects)
      .where(eq(subjects.subjectId, subjectId))
      .limit(1);
    return row ? Subject.with(toSubjectProps(row)) : null;
  }

  async findByCourseId(courseId: string): Promise<Subject[]> {
    if (!UUID_PATTERN.test(courseId)) return [];
    const rows = await this.db
      .select()
      .from(subjects)
      .where(eq(subjects.courseId, courseId))
      .orderBy(asc(subjects.sortKey), asc(subjects.subjectId));
    return rows.map((row) => Subject.with(toSubjectProps(row)));
  }

  async findByCourseIdAndName(courseId: string, name: string): Promise<Subject | null> {
    if (!UUID_PATTERN.test(courseId)) return null;
    const trimmed = name.trim();
    if (!trimmed) return null;

    const [row] = await this.db
      .select()
      .from(subjects)
      .where(and(eq(subjects.courseId, courseId), ilike(subjects.name, trimmed)))
      .limit(1);
    return row ? Subject.with(toSubjectProps(row)) : null;
  }

  withTransaction(transaction: TransactionContext): SubjectRepository {
    return new DrizzleORMSubjectRepository(unwrapTransactionContext(transaction));
  }
}