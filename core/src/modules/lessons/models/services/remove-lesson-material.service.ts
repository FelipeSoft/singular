import type { TransactionContext } from '../../../../shared/transaction-context';
import type {
  FileUploadLessonConsumerFacade,
} from '../../../../test-support/stub-file-upload-facade';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../identity-access-management/models/domain/user-role';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface RemoveLessonMaterialInput {
  lessonId: string;
  fileId: string;
  idempotencyKey: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface RemoveLessonMaterialOutput {
  lessonId: string;
  fileIds: string[];
}

export interface RemoveLessonMaterialUseCase {
  execute(input: RemoveLessonMaterialInput): Promise<RemoveLessonMaterialOutput>;
}

export class RemoveLessonMaterialService implements RemoveLessonMaterialUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly fileUploadFacade: FileUploadLessonConsumerFacade,
  ) {}

  async execute(input: RemoveLessonMaterialInput): Promise<RemoveLessonMaterialOutput> {
    if (input.actorRole !== 'TEACHER' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to remove materials from this lesson.');
    }

    const lesson = await this.lessonRepository.findById(input.lessonId);
    if (!lesson) {
      throw LessonsDomainError.notFound(input.lessonId);
    }

    if (input.actorRole === 'TEACHER' && (!input.actorMemberId || input.actorMemberId !== lesson.memberId)) {
      throw HttpProblemError.forbidden('You do not have permission to remove materials from this lesson.');
    }

    if (lesson.status === 'CANCELED') {
      throw LessonsDomainError.invalidStateTransition(lesson.status, 'REMOVE_MATERIAL');
    }

    if (!lesson.fileIds.includes(input.fileId)) {
      throw LessonsDomainError.materialNotFound(lesson.lessonId, input.fileId);
    }

    const previousStatus = lesson.status;
    lesson.removeFile(input.fileId);

    const repo = input.transaction
      ? this.lessonRepository.withTransaction(input.transaction)
      : this.lessonRepository;

    await repo.save(lesson, {
      eventType: 'LessonMaterialRemoved',
      previousStatus,
      newStatus: lesson.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    await this.fileUploadFacade.releaseFile({
      fileId: input.fileId,
      correlationId: input.correlationId,
      ...(input.transaction !== undefined && { transaction: input.transaction }),
    });

    return {
      lessonId: lesson.lessonId,
      fileIds: [...lesson.fileIds],
    };
  }
}