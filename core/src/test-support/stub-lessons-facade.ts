import { validate as isUuid } from "uuid";
import type {
  HasScheduledLessonsForEnrollmentInput,
  HasScheduledLessonsForEnrollmentOutput,
  LessonsEnrollmentContract,
} from "../modules/lessons/facades/enrollment-lessons-contract";
import { StubLessonsTeacherSchedule } from "./stub-lessons-teacher-schedule";

interface LessonFixture {
  lessonId: string;
  classroomGroupId: string;
  subjectId: string;
  status: "SCHEDULED" | "TAUGHT" | "CANCELED";
}

export class StubLessonsFacade
  extends StubLessonsTeacherSchedule
  implements LessonsEnrollmentContract
{
  readonly enrollmentCalls: HasScheduledLessonsForEnrollmentInput[] = [];
  private readonly lessons = new Map<string, LessonFixture>();
  private enrollmentFailure: Error | undefined;

  seedLesson(lesson: LessonFixture): this {
    this.lessons.set(lesson.lessonId, { ...lesson });
    return this;
  }

  failNextEnrollmentCallWith(error: Error): this {
    this.enrollmentFailure = error;
    return this;
  }

  async hasScheduledLessonsForEnrollment(
    input: HasScheduledLessonsForEnrollmentInput,
  ): Promise<HasScheduledLessonsForEnrollmentOutput> {
    if (
      input.subjectIds.length === 0 ||
      ![
        input.enrollmentId,
        input.classroomGroupId,
        input.correlationId,
        ...input.subjectIds,
      ].every(isUuid)
    ) {
      throw new Error("Invalid enrollment lesson query");
    }
    this.enrollmentCalls.push(structuredClone(input));
    if (this.enrollmentFailure) {
      const failure = this.enrollmentFailure;
      this.enrollmentFailure = undefined;
      throw failure;
    }
    const scheduledLessonIds = [...this.lessons.values()]
      .filter(
        (lesson) =>
          lesson.status === "SCHEDULED" &&
          lesson.classroomGroupId === input.classroomGroupId &&
          input.subjectIds.includes(lesson.subjectId),
      )
      .map((lesson) => lesson.lessonId);
    return {
      scheduledLessonIds,
      scheduledLessonCount: scheduledLessonIds.length,
      hasScheduledLessons: scheduledLessonIds.length > 0,
    };
  }
}
