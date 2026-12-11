import type { TransactionContext } from '../../../../shared/transaction-context';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../identity-access-management/models/domain/user-role';
import type { LessonsQueryFacade } from '../../facades/lessons-query-facade';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface UpdateLessonInput {
  lessonId: string;
  idempotencyKey: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  content?: string;
  scheduledFor?: string;
  startTime?: string;
  endTime?: string;
  lessonDurationMinutes?: number;
  room?: string | null;
  transaction?: TransactionContext;
}

export interface UpdateLessonOutput {
  lessonId: string;
  room: string | null;
  scheduledFor: string;
  startTime: string;
  endTime: string;
  lessonDurationMinutes: number;
  content: string;
}

export interface UpdateLessonUseCase {
  execute(input: UpdateLessonInput): Promise<UpdateLessonOutput>;
}

export class UpdateLessonService implements UpdateLessonUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly lessonsQueryFacade: LessonsQueryFacade,
  ) {}

  async execute(input: UpdateLessonInput): Promise<UpdateLessonOutput> {
    if (input.actorRole !== 'TEACHER' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to update this lesson.');
    }

    const lesson = await this.lessonRepository.findById(input.lessonId);
    if (!lesson) {
      throw LessonsDomainError.notFound(input.lessonId);
    }

    if (input.actorRole === 'TEACHER' && (!input.actorMemberId || input.actorMemberId !== lesson.memberId)) {
      throw HttpProblemError.forbidden('You do not have permission to update this lesson.');
    }

    if (lesson.status !== 'SCHEDULED') {
      throw LessonsDomainError.invalidStateTransition(lesson.status, 'UPDATE');
    }

    const nextScheduledFor = input.scheduledFor ?? lesson.scheduledFor;
    const nextStartTime = input.startTime ?? lesson.startTime;
    const nextEndTime = input.endTime ?? lesson.endTime;

    if (
      input.scheduledFor !== undefined ||
      input.startTime !== undefined ||
      input.endTime !== undefined
    ) {
      const conflicts = await this.lessonsQueryFacade.findScheduleConflicts({
        classroomGroupId: lesson.classroomGroupId,
        memberId: lesson.memberId,
        scheduledFor: nextScheduledFor,
        startTime: nextStartTime,
        endTime: nextEndTime,
        excludeLessonId: lesson.lessonId,
        correlationId: input.correlationId,
      });

      if (conflicts.hasConflict) {
        throw LessonsDomainError.scheduleConflict(nextScheduledFor, nextStartTime, nextEndTime);
      }
    }

    const previousStatus = lesson.status;
    lesson.updateDetails({
      ...(input.content !== undefined && { content: input.content }),
      ...(input.scheduledFor !== undefined && { scheduledFor: input.scheduledFor }),
      ...(input.startTime !== undefined && { startTime: input.startTime }),
      ...(input.endTime !== undefined && { endTime: input.endTime }),
      ...(input.lessonDurationMinutes !== undefined && {
        lessonDurationMinutes: input.lessonDurationMinutes,
      }),
      ...(input.room !== undefined && { room: input.room }),
    });

    const repo = input.transaction
      ? this.lessonRepository.withTransaction(input.transaction)
      : this.lessonRepository;

    await repo.save(lesson, {
      eventType: 'LessonUpdated',
      previousStatus,
      newStatus: lesson.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      lessonId: lesson.lessonId,
      room: lesson.room,
      scheduledFor: lesson.scheduledFor,
      startTime: lesson.startTime,
      endTime: lesson.endTime,
      lessonDurationMinutes: lesson.lessonDurationMinutes,
      content: lesson.content,
    };
  }
}