import { validate as isUuid } from "uuid";
import type {
  ListTaughtLessonIdsForClassroomSubjectInput,
  ListTaughtLessonIdsForClassroomSubjectOutput,
  LessonsContract,
  ValidateLessonForAttendanceInput,
  ValidateLessonForAttendanceOutput,
} from "../modules/lessons/facades/lessons-contract";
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
  teacherId?: string | null;
  scheduledFor?: Date | null;
}

export class StubLessonsFacade
  extends StubLessonsTeacherSchedule
  implements LessonsContract, LessonsEnrollmentContract
{
  readonly enrollmentCalls: HasScheduledLessonsForEnrollmentInput[] = [];
  private readonly lessons = new Map<string, LessonFixture>();
  private enrollmentFailure: Error | undefined;

  seedLesson(lesson: LessonFixture): this {
    this.lessons.set(lesson.lessonId.toLowerCase(), { ...lesson });
    return this;
  }

  failNextEnrollmentCallWith(error: Error): this {
    this.enrollmentFailure = error;
    return this;
  }

  clear(): void {
    super.clear();
    this.lessons.clear();
    this.enrollmentCalls.length = 0;
    this.enrollmentFailure = undefined;
  }

  async validateLessonForAttendance(
    input: ValidateLessonForAttendanceInput,
  ): Promise<ValidateLessonForAttendanceOutput> {
    if (![input.lessonId, input.correlationId].every(isUuid)) {
      throw new Error("Invalid lesson attendance query");
    }
    const lesson = this.lessons.get(input.lessonId.toLowerCase());
    return {
      exists: Boolean(lesson),
      isTaught: lesson?.status === "TAUGHT",
      status: lesson?.status ?? null,
      classroomGroupId: lesson?.classroomGroupId ?? null,
      subjectId: lesson?.subjectId ?? null,
      teacherId: lesson?.teacherId ?? null,
      scheduledFor: lesson?.scheduledFor
        ? new Date(lesson.scheduledFor)
        : null,
    };
  }

  async listTaughtLessonIdsForClassroomSubject(
    input: ListTaughtLessonIdsForClassroomSubjectInput,
  ): Promise<ListTaughtLessonIdsForClassroomSubjectOutput> {
    if (
      ![
        input.classroomGroupId,
        input.subjectId,
        input.correlationId,
      ].every(isUuid)
    ) {
      throw new Error("Invalid taught lesson query");
    }
    return {
      lessonIds: [...this.lessons.values()]
        .filter(
          (lesson) =>
            lesson.status === "TAUGHT" &&
            lesson.classroomGroupId.toLowerCase() ===
              input.classroomGroupId.toLowerCase() &&
            lesson.subjectId.toLowerCase() === input.subjectId.toLowerCase(),
        )
        .map((lesson) => lesson.lessonId),
    };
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
