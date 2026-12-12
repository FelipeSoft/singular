import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test-support/test-database';
import { ClassroomGroup } from '../domain/classroom-group';
import { Course } from '../domain/course';
import { DrizzleORMClassroomGroupRepository } from './drizzle-classroom-group-repository';
import { DrizzleORMCourseRepository } from './drizzle-course-repository';

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);
const describeDb = hasTestDb ? describe : describe.skip;

describeDb('DrizzleORMClassroomGroupRepository integration', () => {
  let testDb: TestDatabase;
  let courseRepo: DrizzleORMCourseRepository;
  let groupRepo: DrizzleORMClassroomGroupRepository;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    courseRepo = new DrizzleORMCourseRepository(testDb.db);
    groupRepo = new DrizzleORMClassroomGroupRepository(testDb.db);
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  it('persists classroom group with offerings, enforces optimistic locking, and detects schedule conflicts', async () => {
    const actorId = randomUUID();
    const correlationId = randomUUID();
    const teacherId = randomUUID();

    const course = Course.create({ name: 'Sistemas de Informação', description: null });
    const subject = course.addSubject({
      name: 'Arquitetura de Software',
      workloadHours: 60,
      sortKey: 1,
    });

    const courseIdempotencyKey = randomUUID();
    await courseRepo.create(course, courseIdempotencyKey, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: 'CourseCreated',
      actorId,
      correlationId,
      idempotencyKey: courseIdempotencyKey,
      details: { name: course.name },
    });

    const group = ClassroomGroup.create({
      courseId: course.courseId,
      academicTerm: '2026.1',
      sortKey: 1,
      maxCapacity: 2,
    });
    group.offerSubject(subject.subjectId, teacherId, 'SEG 08:00-09:40');

    const groupIdempotencyKey = randomUUID();
    const created = await groupRepo.create(group, groupIdempotencyKey, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: 'ClassroomGroupCreated',
      actorId,
      correlationId,
      idempotencyKey: groupIdempotencyKey,
      details: { academicTerm: group.academicTerm },
    });

    expect(created.version).toBe(1);
    expect(created.offerings).toHaveLength(1);

    const conflicts = await groupRepo.findTeacherScheduleConflicts(
      teacherId,
      '2026.1',
      'SEG 09:00-10:30',
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.classroomGroupId).toBe(group.classroomGroupId);

    const nextGroup = ClassroomGroup.with(created.toSnapshot());
    nextGroup.reserveSeat();

    const updated = await groupRepo.saveWithOptimisticLock(nextGroup, 1, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: 'ClassroomSeatReserved',
      actorId,
      correlationId,
      idempotencyKey: randomUUID(),
      details: { enrolledCount: 1 },
    });
    expect(updated.enrolledCount).toBe(1);
    expect(updated.version).toBe(2);

    const staleGroup = ClassroomGroup.with(created.toSnapshot());
    staleGroup.reserveSeat();
    await expect(groupRepo.saveWithOptimisticLock(staleGroup, 1)).rejects.toMatchObject({
      code: 'ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT',
    });

    // Turma cancelada libera o horário do professor para outra oferta.
    const canceledGroup = ClassroomGroup.with(updated.toSnapshot());
    canceledGroup.cancel();
    await groupRepo.save(canceledGroup, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: group.classroomGroupId,
      eventType: 'ClassroomGroupCanceled',
      actorId,
      correlationId,
      idempotencyKey: randomUUID(),
      details: {},
    });
    await expect(
      groupRepo.findTeacherScheduleConflicts(teacherId, '2026.1', 'SEG 09:00-10:30'),
    ).resolves.toHaveLength(0);
  });
});