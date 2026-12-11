import { randomUUID } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { Lesson } from '../models/domain/lesson';
import { DrizzleORMLessonRepository } from '../models/repositories/drizzle-lesson-repository';
import { LessonsFacade } from './lessons-facade';

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);
const describeDb = hasTestDb ? describe : describe.skip;

describeDb('LessonsFacade real inter-module contracts', () => {
  let database: TestDatabase;
  let repository: DrizzleORMLessonRepository;
  let facade: LessonsFacade;

  beforeAll(async () => {
    database = await createTestDatabase();
    repository = new DrizzleORMLessonRepository(database.db);
    facade = new LessonsFacade(repository);
  });

  afterAll(async () => {
    await database?.dispose();
  });

  it('serves teacher, enrollment, attendance, and classroom lookups from persisted lessons', async () => {
    const classroomGroupId = uuidv7();
    const subjectId = uuidv7();
    const teacherId = uuidv7();
    const actorId = uuidv7();
    const correlationId = uuidv7();
    const lesson = Lesson.create({
      classroomGroupId,
      subjectId,
      memberId: teacherId,
      content: 'Scheduled lesson',
      scheduledFor: '2099-12-20',
      startTime: '08:00',
      endTime: '09:00',
      lessonDurationMinutes: 60,
    });
    const scheduledKey = randomUUID();
    await repository.save(lesson, {
      eventType: 'LessonScheduled',
      previousStatus: null,
      newStatus: 'SCHEDULED',
      actorId,
      correlationId,
      idempotencyKey: scheduledKey,
    });

    expect(await facade.hasScheduledLessonsForTeacher({
      memberId: teacherId,
      referenceDate: new Date('2099-01-01T00:00:00Z'),
      correlationId,
    })).toMatchObject({
      hasBlockingScheduledLessons: true,
      scheduledLessonCount: 1,
      scheduledLessonIds: [lesson.lessonId],
    });
    expect(await facade.hasScheduledLessonsForEnrollment({
      enrollmentId: uuidv7(),
      classroomGroupId,
      subjectIds: [subjectId],
      correlationId,
    })).toMatchObject({ hasScheduledLessons: true, scheduledLessonIds: [lesson.lessonId] });
    expect(await facade.validateLessonForAttendance({ lessonId: lesson.lessonId, correlationId }))
      .toMatchObject({
        exists: true,
        isTaught: false,
        status: 'SCHEDULED',
        classroomGroupId,
        subjectId,
        teacherId,
      });
    expect(await facade.areAllScheduledLessonsCompletedForClassroom({ classroomGroupId, correlationId }))
      .toMatchObject({ allCompleted: false, remainingScheduledCount: 1 });

    lesson.teach('Lesson completed', '2100-01-01');
    await repository.save(lesson, {
      eventType: 'LessonTaught',
      previousStatus: 'SCHEDULED',
      newStatus: 'TAUGHT',
      actorId,
      correlationId,
      idempotencyKey: randomUUID(),
    });

    expect(await facade.listTaughtLessonIdsForClassroomSubject({
      classroomGroupId,
      subjectId,
      correlationId,
    })).toEqual({ lessonIds: [lesson.lessonId] });
    expect(await facade.hasLessonsForSubjectInCourse({
      courseId: uuidv7(),
      subjectId,
      correlationId,
    })).toMatchObject({ hasLinkedLessons: true, lessonIds: [lesson.lessonId] });
    expect(await facade.areAllScheduledLessonsCompletedForClassroom({ classroomGroupId, correlationId }))
      .toMatchObject({ allCompleted: true, remainingScheduledCount: 0 });
    expect(await facade.validateLessonForAttendance({ lessonId: lesson.lessonId, correlationId }))
      .toMatchObject({ isTaught: true, status: 'TAUGHT' });
  });
});
