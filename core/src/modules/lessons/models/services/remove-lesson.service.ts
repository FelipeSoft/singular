import type { TransactionContext } from '../../../../shared/transaction-context';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../identity-access-management/models/domain/user-role';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface RemoveLessonInput {
  lessonId: string;
  idempotencyKey: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface RemoveLessonOutput {
  lessonId: string;
  removed: boolean;
}

export interface RemoveLessonUseCase {
  execute(input: RemoveLessonInput): Promise<RemoveLessonOutput>;
}

export class RemoveLessonService implements RemoveLessonUseCase {
  constructor(private readonly lessonRepository: LessonRepository) {}

  async execute(input: RemoveLessonInput): Promise<RemoveLessonOutput> {
    if (input.actorRole !== 'TEACHER' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to remove this lesson.');
    }

    const lesson = await this.lessonRepository.findById(input.lessonId);
    if (!lesson) {
      throw LessonsDomainError.notFound(input.lessonId);
    }

    if (input.actorRole === 'TEACHER' && (!input.actorMemberId || input.actorMemberId !== lesson.memberId)) {
      throw HttpProblemError.forbidden('You do not have permission to remove this lesson.');
    }

    if (lesson.status !== 'SCHEDULED') {
      throw LessonsDomainError.invalidStateTransition(lesson.status, 'REMOVE');
    }

    const previousStatus = lesson.status;
    const repo = input.transaction
      ? this.lessonRepository.withTransaction(input.transaction)
      : this.lessonRepository;

    await repo.save(lesson, {
      eventType: 'LessonRemoved',
      previousStatus,
      newStatus: lesson.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      lessonId: lesson.lessonId,
      removed: true,
    };
  }
}