import type { PaginatedResponse } from '../../../shared/http/pagination';
import type { LessonProps, LessonStatus } from '../models/domain/lesson';
import type { LessonMaterialDetail } from '../models/services';
import type { LessonDisplayLabel } from '../../academic-catalog/facades/academic-catalog-operations-contract';

export interface LessonResponse {
  lessonId: string;
  classroomGroupId: string;
  subjectId: string;
  memberId: string;
  status: LessonStatus | string;
  content: string;
  scheduledFor: string;
  startTime: string;
  endTime: string;
  lessonDurationMinutes: number;
  room: string | null;
  fileIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LessonMaterialResponse {
  fileId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  downloadUrl: string;
  expiresAt: string;
}

export interface LessonDetailsResponse extends LessonResponse {
  materials: LessonMaterialResponse[];
}

export interface LessonListItemResponse extends LessonResponse {
  courseName: string | null;
  subjectName: string | null;
  academicTerm: string | null;
  sortKey: number | null;
}

export const toLessonResponse = (
  lesson: LessonProps & { status?: LessonStatus },
): LessonResponse => ({
  lessonId: lesson.lessonId,
  classroomGroupId: lesson.classroomGroupId,
  subjectId: lesson.subjectId,
  memberId: lesson.memberId,
  status: lesson.status ?? 'SCHEDULED',
  content: lesson.content,
  scheduledFor: lesson.scheduledFor,
  startTime: lesson.startTime,
  endTime: lesson.endTime,
  lessonDurationMinutes: lesson.lessonDurationMinutes,
  room: lesson.room,
  fileIds: [...lesson.fileIds],
  createdAt: lesson.createdAt.toISOString(),
  updatedAt: lesson.updatedAt.toISOString(),
});

const toMaterialResponse = (material: LessonMaterialDetail): LessonMaterialResponse => ({
  fileId: material.fileId,
  fileName: material.fileName,
  contentType: material.contentType,
  sizeBytes: material.sizeBytes,
  downloadUrl: material.downloadUrl,
  expiresAt: material.expiresAt.toISOString(),
});

export const toLessonDetailsResponse = (
  lesson: LessonProps & { status?: LessonStatus },
  materials: LessonMaterialDetail[],
): LessonDetailsResponse => ({
  ...toLessonResponse(lesson),
  materials: materials.map(toMaterialResponse),
});

export const toLessonListResponse = (
  items: Array<LessonProps & { status?: LessonStatus }>,
  page: number,
  limit: number,
  total: number,
  labels: LessonDisplayLabel[],
): PaginatedResponse<LessonListItemResponse> => ({
  data: items.map((item) => {
    const label = labels.find(
      (candidate) =>
        candidate.classroomGroupId.toLowerCase() === item.classroomGroupId.toLowerCase() &&
        candidate.subjectId.toLowerCase() === item.subjectId.toLowerCase(),
    );
    return {
      ...toLessonResponse(item),
      courseName: label?.courseName ?? null,
      subjectName: label?.subjectName ?? null,
      academicTerm: label?.academicTerm ?? null,
      sortKey: label?.sortKey ?? null,
    };
  }),
  meta: { page, limit, total },
});