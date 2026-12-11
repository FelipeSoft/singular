import type { TransactionContext } from '../../../../shared/transaction-context';
import type { FileUploadLessonConsumerFacade } from '../../../../test-support/stub-file-upload-facade';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../identity-access-management/models/domain/user-role';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface AttachLessonMaterialInput {
  lessonId: string;
  fileId: string;
  idempotencyKey: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface LessonMaterialsOutput {
  lessonId: string;
  fileIds: string[];
}

export interface AttachLessonMaterialUseCase {
  execute(input: AttachLessonMaterialInput): Promise<LessonMaterialsOutput>;
}

export class AttachLessonMaterialService implements AttachLessonMaterialUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly fileUploadFacade: FileUploadLessonConsumerFacade,
  ) {}

  async execute(input: AttachLessonMaterialInput): Promise<LessonMaterialsOutput> {
    if (input.actorRole !== 'TEACHER' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to attach materials to this lesson.');
    }

    const lesson = await this.lessonRepository.findById(input.lessonId);
    if (!lesson) {
      throw LessonsDomainError.notFound(input.lessonId);
    }

    if (input.actorRole === 'TEACHER' && (!input.actorMemberId || input.actorMemberId !== lesson.memberId)) {
      throw HttpProblemError.forbidden('You do not have permission to attach materials to this lesson.');
    }

    if (lesson.status === 'CANCELED') {
      throw LessonsDomainError.invalidStateTransition(lesson.status, 'ATTACH_MATERIAL');
    }

    if (lesson.fileIds.includes(input.fileId)) {
      throw LessonsDomainError.invalidStateTransition(lesson.status, 'ATTACH_MATERIAL_DUPLICATE');
    }

    const previousStatus = lesson.status;

    await this.fileUploadFacade.consumeUpload({
      fileId: input.fileId,
      purpose: 'LESSON_MATERIAL',
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      ...(input.transaction !== undefined && { transaction: input.transaction }),
    });

    lesson.addFile(input.fileId);

    const repo = input.transaction
      ? this.lessonRepository.withTransaction(input.transaction)
      : this.lessonRepository;

    await repo.save(lesson, {
      eventType: 'LessonMaterialAttached',
      previousStatus,
      newStatus: lesson.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      lessonId: lesson.lessonId,
      fileIds: [...lesson.fileIds],
    };
  }
}