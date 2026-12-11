import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test-support/test-database';
import { Course } from '../domain/course';
import { DrizzleORMCourseRepository } from './drizzle-course-repository';

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);
const describeDb = hasTestDb ? describe : describe.skip;

describeDb('DrizzleORMCourseRepository integration', () => {
  let testDb: TestDatabase;
  let repository: DrizzleORMCourseRepository;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    repository = new DrizzleORMCourseRepository(testDb.db);
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  it('persists a course with subjects, supports idempotent replay, and detects key conflict', async () => {
    const course = Course.create({
      name: 'Engenharia de Produção',
      description: 'Matriz inicial',
    });
    const subj1 = course.addSubject({
      name: 'Introdução à Administração',
      workloadHours: 60,
      sortKey: 1,
    });
    course.addSubject({
      name: 'Gestão de Operações',
      workloadHours: 60,
      sortKey: 2,
      prerequisiteSubjectIds: [subj1.subjectId],
    });

    const idempotencyKey = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();

    const created = await repository.create(course, idempotencyKey, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: 'CourseCreated',
      actorId,
      correlationId,
      idempotencyKey,
      details: { name: course.name },
    });

    const replayed = await repository.create(
      Course.create({ name: 'Outro Curso', description: null }),
      idempotencyKey,
      {
        aggregateType: 'COURSE',
        aggregateId: course.courseId,
        eventType: 'CourseCreated',
        actorId,
        correlationId,
        idempotencyKey,
        details: { name: course.name },
      },
    );

    expect(replayed.courseId).toBe(created.courseId);

    const loaded = await repository.findById(course.courseId);
    expect(loaded).not.toBeNull();
    expect(loaded?.subjects).toHaveLength(2);
    expect(loaded?.totalWorkloadHours).toBe(120);

    await expect(
      repository.save(loaded!, {
        aggregateType: 'COURSE',
        aggregateId: course.courseId,
        eventType: 'CourseUpdated',
        actorId,
        correlationId,
        idempotencyKey,
        details: { action: 'different-operation' },
      }),
    ).rejects.toMatchObject({ code: 'ACADEMIC_CATALOG_IDEMPOTENCY_KEY_CONFLICT' });
  });
});