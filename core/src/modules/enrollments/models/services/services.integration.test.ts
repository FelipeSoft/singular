import { randomUUID } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test-support/test-database';
import { StubAcademicCatalogFacade } from '../../../../test-support/stub-academic-catalog-facade';
import { StubAttendanceTrackingFacade } from '../../../../test-support/stub-attendance-tracking-facade';
import { EnrollmentsQueryFacade } from '../../facades/enrollments-query-facade';
import { Enrollment } from '../domain/enrollment';
import { DrizzleORMEnrollmentRepository } from '../repositories/drizzle-enrollment-repository';
import { AddEnrollmentSubjectService, EnrollmentCommandService, RemoveEnrollmentSubjectService, UpdateEnrollmentSubjectsService } from './index';

let database: TestDatabase;
beforeAll(async () => { database = await createTestDatabase(); });
afterAll(async () => database?.dispose());

it('IT-FAC-06 e IT-FAC-07 validam adição e remoção individuais contra o histórico de disciplinas concluídas', async () => {
  const repository = new DrizzleORMEnrollmentRepository(database.db);
  const query = new EnrollmentsQueryFacade(repository);
  const commands = new EnrollmentCommandService(repository);
  const academicCatalog = new StubAcademicCatalogFacade();
  const attendanceTracking = new StubAttendanceTrackingFacade();
  const update = new UpdateEnrollmentSubjectsService(commands, query, academicCatalog, attendanceTracking);
  const add = new AddEnrollmentSubjectService(update);
  const remove = new RemoveEnrollmentSubjectService(update);
  const studentId = uuidv7();
  const courseId = uuidv7();
  const classroomGroupId = uuidv7();
  const first = uuidv7();
  const second = uuidv7();
  const prerequisite = uuidv7();
  const actorId = uuidv7();
  const correlationId = randomUUID();
  academicCatalog.seedCourse(courseId).seedClassroom({ courseId, classroomGroupId, maxCapacity: 3, enrolledCount: 0, status: 'OPEN',
    version: 1, offerings: { [first]: { scheduleSlot: '1' }, [second]: { scheduleSlot: '2', prerequisiteIds: [prerequisite] } } });

  const current = Enrollment.create({ studentId, courseId, classroomGroupId, sortKey: 2, subjectIds: [first] });
  const history = Enrollment.create({ studentId, courseId, classroomGroupId, sortKey: 1, subjectIds: [prerequisite] });
  for (const enrollment of [current, history]) {
    await repository.create(enrollment, { actorId, correlationId, idempotencyKey: randomUUID(), commandType: 'create', primaryEvent: 'EnrollmentCreated' });
  }
  const input = { enrollmentId: current.enrollmentId, subjectId: second, actorId, correlationId, idempotencyKey: randomUUID() };
  await expect(add.execute(input)).rejects.toMatchObject({ code: 'ENROLLMENT_SUBJECTS_VALIDATION_FAILED' });
  expect((await repository.findById(current.enrollmentId))?.subjectIds).toEqual([first]);
  await repository.save(Enrollment.with({ ...history.toSnapshot(), status: 'COMPLETED' }));
  await expect(add.execute(input)).resolves.toMatchObject({ subjectIds: [first, second] });
  await expect(add.execute(input)).resolves.toMatchObject({ subjectIds: [first, second] });
  await expect(remove.execute(input)).rejects.toMatchObject({ code: 'ENROLLMENT_IDEMPOTENCY_KEY_CONFLICT' });
  await expect(remove.execute({ ...input, idempotencyKey: randomUUID() })).resolves.toMatchObject({ subjectIds: [first] });
  await expect(remove.execute({ ...input, subjectId: first, idempotencyKey: randomUUID() }))
    .rejects.toMatchObject({ code: 'ENROLLMENT_SUBJECTS_VALIDATION_FAILED' });
  expect(attendanceTracking.synchronizations).toHaveLength(0);
});
