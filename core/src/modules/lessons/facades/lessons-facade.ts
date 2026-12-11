import type { Lesson } from '../models/domain/lesson';
import type { LessonRepository, LessonReportQueryFilter } from '../models/repositories/lesson-repository';
import type { LessonsContract } from './lessons-contract';
import type { LessonsEnrollmentContract } from './enrollment-lessons-contract';
import type { LessonsSubjectClassroomContract } from './subject-classroom-lessons-contract';
import type { LessonsTeacherScheduleLookup } from './teacher-schedule-contract';

export interface HasScheduledLessonsForTeacherInput {
  memberId: string;
  referenceDate?: Date | null;
  correlationId: string;
}

export interface HasScheduledLessonsForTeacherOutput {
  hasBlockingScheduledLessons: boolean;
  scheduledLessonCount: number;
  scheduledLessonIds: string[];
}

export interface LessonsFacadeInterface extends LessonsContract, LessonsEnrollmentContract,
  LessonsSubjectClassroomContract, LessonsTeacherScheduleLookup {
  hasScheduledLessonsForTeacher(
    input: HasScheduledLessonsForTeacherInput,
  ): Promise<HasScheduledLessonsForTeacherOutput>;
}

export class LessonsFacade implements LessonsFacadeInterface {
  constructor(private readonly lessonRepository: LessonRepository) {}

  async hasScheduledLessonsForTeacher(
    input: HasScheduledLessonsForTeacherInput,
  ): Promise<HasScheduledLessonsForTeacherOutput> {
    const result = await this.findAllReportedLessons({
      classroomGroupId: null,
      subjectId: null,
      memberId: input.memberId,
      from: input.referenceDate?.toISOString().slice(0, 10) ?? null,
      to: null,
      statuses: ['SCHEDULED'],
    });

    const scheduledLessonIds = result.lessons
      .filter((lesson) => lesson.status === 'SCHEDULED')
      .map((lesson) => lesson.lessonId);

    return {
      hasBlockingScheduledLessons: scheduledLessonIds.length > 0,
      scheduledLessonCount: result.totalCount,
      scheduledLessonIds,
    };
  }

  async validateLessonForAttendance(input: {
    lessonId: string;
    correlationId: string;
  }) {
    const lesson = await this.lessonRepository.findById(input.lessonId);
    return {
      exists: lesson !== null,
      isTaught: lesson?.status === 'TAUGHT',
      status: lesson?.status ?? null,
      classroomGroupId: lesson?.classroomGroupId ?? null,
      subjectId: lesson?.subjectId ?? null,
      teacherId: lesson?.memberId ?? null,
      scheduledFor: lesson ? new Date(`${lesson.scheduledFor}T00:00:00.000Z`) : null,
    };
  }

  async listTaughtLessonIdsForClassroomSubject(input: {
    classroomGroupId: string;
    subjectId: string;
    correlationId: string;
  }) {
    const lessonIds = await this.lessonRepository.listTaughtLessonIdsForClassroomSubject(
      input.classroomGroupId,
      input.subjectId,
    );
    return { lessonIds };
  }

  async hasScheduledLessonsForEnrollment(input: {
    enrollmentId: string;
    classroomGroupId: string;
    subjectIds: string[];
    correlationId: string;
  }) {
    if (input.subjectIds.length === 0) {
      return {
        hasScheduledLessons: false,
        scheduledLessonCount: 0,
        scheduledLessonIds: [],
      };
    }
    const result = await this.findAllReportedLessons({
      classroomGroupId: input.classroomGroupId,
      ...(input.subjectIds.length === 1 ? { subjectId: input.subjectIds[0]! } : {}),
      from: null,
      to: null,
      statuses: ['SCHEDULED'],
    });
    const matches = input.subjectIds.length > 1
      ? result.lessons.filter((lesson) => input.subjectIds.includes(lesson.subjectId))
      : result.lessons;
    const scheduledLessonIds = matches.map((lesson) => lesson.lessonId);
    return {
      hasScheduledLessons: scheduledLessonIds.length > 0,
      scheduledLessonCount: scheduledLessonIds.length,
      scheduledLessonIds,
    };
  }

  async hasLessonsForSubjectInCourse(input: {
    courseId: string;
    subjectId: string;
    classroomGroupIds?: string[];
    correlationId: string;
  }) {
    const found = await this.lessonRepository.hasLessonsBySubjectAndClassrooms(
      input.subjectId,
      input.classroomGroupIds,
    );
    return {
      hasLinkedLessons: found.length > 0,
      lessonCount: found.length,
      lessonIds: found.map((lesson) => lesson.lessonId),
    };
  }

  async areAllScheduledLessonsCompletedForClassroom(input: {
    classroomGroupId: string;
    correlationId: string;
  }) {
    const result = await this.findAllReportedLessons({
      classroomGroupId: input.classroomGroupId,
      from: null,
      to: null,
      statuses: ['SCHEDULED'],
    });
    const remainingScheduledLessonIds = result.lessons
      .filter((lesson) => lesson.status === 'SCHEDULED')
      .map((lesson) => lesson.lessonId);
    return {
      allCompleted: remainingScheduledLessonIds.length === 0,
      remainingScheduledCount: result.totalCount,
      remainingScheduledLessonIds,
    };
  }

  private async findAllReportedLessons(
    filter: Omit<LessonReportQueryFilter, 'offset' | 'limit'>,
  ) {
    const lessons: Lesson[] = [];
    let totalCount = 0;
    do {
      const page = await this.lessonRepository.findForReport({
        ...filter,
        offset: lessons.length,
        limit: 250,
      });
      if (page.lessons.length === 0 && lessons.length < page.totalCount) {
        throw new Error('Lessons repository returned an incomplete report page.');
      }
      lessons.push(...page.lessons);
      totalCount = page.totalCount;
    } while (lessons.length < totalCount);
    return { lessons, totalCount };
  }
}