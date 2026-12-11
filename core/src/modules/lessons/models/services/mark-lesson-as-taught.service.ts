import type { TransactionContext } from '../../../../shared/transaction-context';
import type { AttendanceTrackingContract } from '../../../attendance-tracking/facades/attendance-tracking-contract';
import type { EnrollmentsContract } from '../../../enrollments/facades/enrollments-contract';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../../shared/http/user-role';
import type { LessonStatus } from '../domain/lesson';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface MarkLessonAsTaughtInput {
  idempotencyKey: string;
  lessonId: string;
  content: string;
  referenceDate: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface MarkLessonAsTaughtOutput {
  lessonId: string;
  status: LessonStatus;
  attendanceSheetCount: number;
}

export interface MarkLessonAsTaughtUseCase {
  execute(input: MarkLessonAsTaughtInput): Promise<MarkLessonAsTaughtOutput>;
}

export class MarkLessonAsTaughtService implements MarkLessonAsTaughtUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly enrollmentsFacade: Pick<EnrollmentsContract, 'listActiveStudentsForClassroomSubject'>,
    private readonly attendanceTrackingFacade: Pick<AttendanceTrackingContract, 'initializeLessonAttendance'>,
  ) {}

  async execute(input: MarkLessonAsTaughtInput): Promise<MarkLessonAsTaughtOutput> {
    if (input.actorRole !== 'TEACHER' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to mark this lesson as taught.');
    }

    const lesson = await this.lessonRepository.findById(input.lessonId);
    if (!lesson) {
      throw LessonsDomainError.notFound(input.lessonId);
    }

    if (input.actorRole === 'TEACHER' && (!input.actorMemberId || input.actorMemberId !== lesson.memberId)) {
      throw HttpProblemError.forbidden('You do not have permission to mark this lesson as taught.');
    }

    if (lesson.status !== 'SCHEDULED') {
      throw LessonsDomainError.invalidStateTransition(lesson.status, 'TEACH');
    }

    if (input.content.trim().length === 0) {
      throw HttpProblemError.validation([
        { field: 'content', message: 'Lesson content is required when marking lesson as taught' },
      ]);
    }

    if (lesson.scheduledFor > input.referenceDate) {
      throw LessonsDomainError.futureLessonCannotBeTaught(lesson.lessonId, lesson.scheduledFor);
    }

    const activeStudents = await this.enrollmentsFacade.listActiveStudentsForClassroomSubject({
      classroomGroupId: lesson.classroomGroupId,
      subjectId: lesson.subjectId,
      correlationId: input.correlationId,
    });

    const activeStudentIds = activeStudents.activeStudentIds ?? [];
    const previousStatus = lesson.status;

    lesson.teach(input.content.trim(), input.referenceDate);

    const repo = input.transaction
      ? this.lessonRepository.withTransaction(input.transaction)
      : this.lessonRepository;

    await repo.save(lesson, {
      eventType: 'LessonTaught',
      previousStatus,
      newStatus: lesson.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    const initialized = await this.attendanceTrackingFacade.initializeLessonAttendance(
      {
        idempotencyKey: input.idempotencyKey,
        lessonId: lesson.lessonId,
        classroomGroupId: lesson.classroomGroupId,
        subjectId: lesson.subjectId,
        activeStudentIds,
        correlationId: input.correlationId,
      },
      input.transaction,
    );

    return {
      lessonId: lesson.lessonId,
      status: lesson.status,
      attendanceSheetCount: initialized.initializedCount ?? activeStudentIds.length,
    };
  }
}