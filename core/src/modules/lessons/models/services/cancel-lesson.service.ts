import type { TransactionContext } from '../../../../shared/transaction-context';
import type {
  AttendanceTrackingLessonConsumerFacade,
} from '../../../../test-support/stub-attendance-tracking-facade';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../identity-access-management/models/domain/user-role';
import type { LessonStatus } from '../domain/lesson';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface CancelLessonInput {
  idempotencyKey: string;
  lessonId: string;
  reason?: string | null;
  referenceDate: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface CancelLessonOutput {
  lessonId: string;
  status: LessonStatus;
  reason: string | null;
}

export interface CancelLessonUseCase {
  execute(input: CancelLessonInput): Promise<CancelLessonOutput>;
}

export class CancelLessonService implements CancelLessonUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly attendanceTrackingFacade: AttendanceTrackingLessonConsumerFacade,
  ) {}

  async execute(input: CancelLessonInput): Promise<CancelLessonOutput> {
    if (input.actorRole !== 'TEACHER' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to cancel this lesson.');
    }

    const lesson = await this.lessonRepository.findById(input.lessonId);
    if (!lesson) {
      throw LessonsDomainError.notFound(input.lessonId);
    }

    if (input.actorRole === 'TEACHER' && (!input.actorMemberId || input.actorMemberId !== lesson.memberId)) {
      throw HttpProblemError.forbidden('You do not have permission to cancel this lesson.');
    }

    if (lesson.status !== 'SCHEDULED') {
      throw LessonsDomainError.invalidStateTransition(lesson.status, 'CANCEL');
    }

    const trimmedReason =
      input.reason === undefined || input.reason === null
        ? null
        : input.reason.trim().length > 0
          ? input.reason.trim()
          : null;

    if (lesson.scheduledFor === input.referenceDate && !trimmedReason) {
      throw HttpProblemError.validation([
        { field: 'reason', message: 'Reason is required when canceling a lesson on the scheduled day' },
      ]);
    }

    const previousStatus = lesson.status;

    await this.attendanceTrackingFacade.cancelLessonAttendancePendencies(
      {
        idempotencyKey: input.idempotencyKey,
        lessonId: lesson.lessonId,
        correlationId: input.correlationId,
      },
      input.transaction,
    );

    lesson.cancel(trimmedReason ?? 'Canceled');

    const repo = input.transaction
      ? this.lessonRepository.withTransaction(input.transaction)
      : this.lessonRepository;

    await repo.save(lesson, {
      eventType: 'LessonCanceled',
      previousStatus,
      newStatus: lesson.status,
      reason: trimmedReason,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      lessonId: lesson.lessonId,
      status: lesson.status,
      reason: trimmedReason,
    };
  }
}