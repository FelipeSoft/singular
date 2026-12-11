import type { LessonStatus } from '../models/domain/lesson';
import type { LessonRepository } from '../models/repositories/lesson-repository';

export interface HasScheduledLessonsForTeacherInput {
  memberId: string;
  referenceDate: Date;
  correlationId: string;
}

export interface HasScheduledLessonsForTeacherOutput {
  hasBlockingScheduledLessons: boolean;
  scheduledLessonIds: string[];
}

export interface LessonsFacadeInterface {
  hasScheduledLessonsForTeacher(
    input: HasScheduledLessonsForTeacherInput,
  ): Promise<HasScheduledLessonsForTeacherOutput>;
}

export class LessonsFacade implements LessonsFacadeInterface {
  constructor(private readonly lessonRepository: LessonRepository) {}

  async hasScheduledLessonsForTeacher(
    input: HasScheduledLessonsForTeacherInput,
  ): Promise<HasScheduledLessonsForTeacherOutput> {
    const fromDate = input.referenceDate.toISOString().slice(0, 10);
    const result = await this.lessonRepository.findForReport({
      classroomGroupId: null,
      subjectId: null,
      memberId: input.memberId,
      from: fromDate,
      to: null,
      statuses: ['SCHEDULED'],
      offset: 0,
      limit: 250,
    });

    const scheduledLessonIds = result.lessons
      .filter((lesson) => lesson.status === 'SCHEDULED' && lesson.scheduledFor >= fromDate)
      .map((lesson) => lesson.lessonId);

    return {
      hasBlockingScheduledLessons: scheduledLessonIds.length > 0,
      scheduledLessonIds,
    };
  }
}