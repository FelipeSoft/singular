import type { LessonProps } from '../models/domain/lesson.js';
import type { LessonRepository } from '../models/repositories/lesson-repository.js';

export interface FindLessonByIdempotencyKeyInput {
  idempotencyKey: string;
  correlationId: string;
}

export interface FindLessonScheduleConflictsInput {
  classroomGroupId: string;
  memberId: string;
  scheduledFor: string;
  startTime: string;
  endTime: string;
  excludeLessonId?: string | null;
  correlationId: string;
}

export interface FindLessonScheduleConflictsOutput {
  hasConflict: boolean;
  classroomConflictLessonIds: string[];
  teacherConflictLessonIds: string[];
}

/**
 * Facade interna de leitura do contexto Lessons (spec 01 §4.2.18).
 * Usada apenas pelos services do próprio Bounded Context Lessons.
 */
export class LessonsQueryFacade {
  constructor(private readonly lessonRepository: LessonRepository) {}

  async findLessonById(lessonId: string): Promise<LessonProps | null> {
    const lesson = await this.lessonRepository.findById(lessonId);
    return lesson ? lesson.toSnapshot() : null;
  }

  async findLessonByIdempotencyKey(
    input: FindLessonByIdempotencyKeyInput,
  ): Promise<LessonProps | null> {
    const lesson = await this.lessonRepository.findByIdempotencyKey(
      input.idempotencyKey,
    );
    return lesson ? lesson.toSnapshot() : null;
  }

  async findScheduleConflicts(
    input: FindLessonScheduleConflictsInput,
  ): Promise<FindLessonScheduleConflictsOutput> {
    const conflicts = await this.lessonRepository.findConflictingLessons({
      classroomGroupId: input.classroomGroupId,
      memberId: input.memberId,
      scheduledFor: input.scheduledFor,
      startTime: input.startTime,
      endTime: input.endTime,
      excludeLessonId: input.excludeLessonId ?? null,
    });

    const classroomConflictLessonIds: string[] = [];
    const teacherConflictLessonIds: string[] = [];

    for (const conflict of conflicts) {
      if (conflict.classroomGroupId === input.classroomGroupId) {
        classroomConflictLessonIds.push(conflict.lessonId);
      }
      if (conflict.memberId === input.memberId) {
        teacherConflictLessonIds.push(conflict.lessonId);
      }
    }

    return {
      hasConflict: conflicts.length > 0,
      classroomConflictLessonIds,
      teacherConflictLessonIds,
    };
  }
}