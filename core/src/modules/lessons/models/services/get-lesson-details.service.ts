import type {
  EnrollmentsLessonConsumerFacade,
} from '../../../../test-support/stub-enrollments-facade';
import type {
  FileUploadLessonConsumerFacade,
} from '../../../../test-support/stub-file-upload-facade';
import type {
  ObjectStorageLessonConsumerFacade,
} from '../../../../test-support/stub-object-storage-facade';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../identity-access-management/models/domain/user-role';
import type { LessonProps } from '../domain/lesson';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface GetLessonDetailsInput {
  lessonId: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
}

export interface LessonMaterialDetail {
  fileId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  downloadUrl: string;
  expiresAt: Date;
}

export interface GetLessonDetailsOutput {
  lesson: LessonProps;
  materials: LessonMaterialDetail[];
}

export interface GetLessonDetailsUseCase {
  execute(input: GetLessonDetailsInput): Promise<GetLessonDetailsOutput>;
}

const DOWNLOAD_URL_TTL_SECONDS = 900;

export class GetLessonDetailsService implements GetLessonDetailsUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly enrollmentsFacade: EnrollmentsLessonConsumerFacade,
    private readonly fileUploadFacade: FileUploadLessonConsumerFacade,
    private readonly storageFacade: ObjectStorageLessonConsumerFacade,
  ) {}

  async execute(input: GetLessonDetailsInput): Promise<GetLessonDetailsOutput> {
    const lesson = await this.lessonRepository.findById(input.lessonId);
    if (!lesson) {
      throw LessonsDomainError.notFound(input.lessonId);
    }

    if (input.actorRole === 'STUDENT') {
      if (!input.actorMemberId) {
        throw HttpProblemError.forbidden('You do not have permission to view this lesson.');
      }
      const enrollmentCheck = await this.enrollmentsFacade.validateActiveStudentEnrollment({
        studentId: input.actorMemberId,
        classroomGroupId: lesson.classroomGroupId,
        subjectId: lesson.subjectId,
        correlationId: input.correlationId,
      });
      if (!enrollmentCheck.hasActiveEnrollment) {
        throw HttpProblemError.forbidden('You do not have permission to view this lesson.');
      }
    } else if (input.actorRole === 'TEACHER') {
      if (!input.actorMemberId || input.actorMemberId !== lesson.memberId) {
        throw HttpProblemError.forbidden('You do not have permission to view this lesson.');
      }
    } else if (input.actorRole !== 'COORDINATOR' && input.actorRole !== 'ADMINISTRATIVE_STAFF') {
      throw HttpProblemError.forbidden('You do not have permission to view this lesson.');
    }

    const snapshot = lesson.toSnapshot();
    if (snapshot.fileIds.length === 0) {
      return {
        lesson: snapshot,
        materials: [],
      };
    }

    const attached = await this.fileUploadFacade.findAttachedFiles({
      fileIds: [...snapshot.fileIds],
      correlationId: input.correlationId,
    });
    const attachedById = new Map(attached.files.map((file) => [file.fileId, file]));

    const materials: LessonMaterialDetail[] = [];
    for (const fileId of snapshot.fileIds) {
      const file = attachedById.get(fileId);
      if (!file) {
        continue;
      }
      const download = await this.storageFacade.createDownloadUrl({
        objectKey: `files/${file.fileId}`,
        expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
        downloadFileName: file.originalFileName,
        correlationId: input.correlationId,
      });
      materials.push({
        fileId: file.fileId,
        fileName: file.originalFileName,
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
        downloadUrl: download.url,
        expiresAt: download.expiresAt,
      });
    }

    return {
      lesson: snapshot,
      materials,
    };
  }
}