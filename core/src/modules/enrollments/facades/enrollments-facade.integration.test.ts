import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { Enrollment } from '../models/domain/enrollment';
import type { EnrollmentStatus } from '../models/domain/enrollment-status';
import { DrizzleORMEnrollmentRepository } from '../models/repositories/drizzle-enrollment-repository';
import { EnrollmentsFacade } from './enrollments-facade';

let database: TestDatabase;
let repository: DrizzleORMEnrollmentRepository;
let facade: EnrollmentsFacade;
beforeAll(async () => {
  database = await createTestDatabase();
  repository = new DrizzleORMEnrollmentRepository(database.db);
  facade = new EnrollmentsFacade(repository);
});
afterAll(async () => database?.dispose());

async function seed(courseId: string, classroomGroupId: string, subjectIds: string[], status: EnrollmentStatus, sortKey = 1) {
  const enrollment = Enrollment.create({ studentId: randomUUID(), courseId, classroomGroupId, subjectIds, sortKey });
  await repository.create(enrollment, { actorId: randomUUID(), correlationId: randomUUID(), idempotencyKey: randomUUID(),
    commandType: 'create', primaryEvent: 'EnrollmentCreated' });
  if (status !== 'PENDING') await repository.save(Enrollment.with({ ...enrollment.toSnapshot(), status }));
  return enrollment;
}

it('IT-FAC-03, IT-FAC-13, IT-FAC-14, IT-FAC-16 and IT-FAC-20 expose the correct scope and states', async () => {
  const courseId = randomUUID();
  const classroomGroupId = randomUUID();
  const subjectId = randomUUID();
  const otherSubject = randomUUID();
  const correlationId = randomUUID();
  const active = await seed(courseId, classroomGroupId, [subjectId], 'ACTIVE');
  const pending = await seed(courseId, classroomGroupId, [subjectId], 'PENDING');
  await seed(courseId, classroomGroupId, [subjectId], 'LOCKED');
  await seed(courseId, classroomGroupId, [subjectId], 'CANCELED');
  await seed(courseId, classroomGroupId, [otherSubject], 'ACTIVE');
  await seed(courseId, randomUUID(), [subjectId], 'ACTIVE');

  await expect(facade.listActiveStudentsForClassroomSubject({ classroomGroupId, subjectId, correlationId }))
    .resolves.toEqual({ activeStudentIds: [active.studentId], totalCount: 1 });
  await expect(facade.validateActiveStudentEnrollment({ classroomGroupId, subjectId, studentId: active.studentId, correlationId }))
    .resolves.toEqual({ hasActiveEnrollment: true, enrollmentId: active.enrollmentId });
  for (const studentId of [pending.studentId, randomUUID()]) {
    await expect(facade.validateActiveStudentEnrollment({ classroomGroupId, subjectId, studentId, correlationId }))
      .resolves.toEqual({ hasActiveEnrollment: false, enrollmentId: null });
  }
  await expect(facade.validateActiveStudentEnrollment({ classroomGroupId, subjectId: otherSubject, studentId: active.studentId, correlationId }))
    .resolves.toEqual({ hasActiveEnrollment: false, enrollmentId: null });
  await expect(facade.hasActiveEnrollmentsForClassroom({ classroomGroupId, subjectId, correlationId }))
    .resolves.toEqual({ hasActiveEnrollments: true, activeEnrollmentCount: 1 });
  await expect(facade.hasActiveEnrollmentsForSubject({ courseId, subjectId, correlationId }))
    .resolves.toEqual({ hasActiveEnrollments: true, activeEnrollmentCount: 3 });
  await expect(facade.hasActiveEnrollmentsForSubject({ courseId, subjectId: randomUUID(), correlationId }))
    .resolves.toEqual({ hasActiveEnrollments: false, activeEnrollmentCount: 0 });
});

it('IT-FAC-24 filters and paginates snapshots with stable ordering and a total independent of the batch', async () => {
  const courseId = randomUUID();
  const classroomGroupId = randomUUID();
  const subjectId = randomUUID();
  const correlationId = randomUUID();
  const matching = [(await seed(courseId, classroomGroupId, [subjectId], 'PENDING')).enrollmentId,
    (await seed(courseId, classroomGroupId, [subjectId], 'ACTIVE')).enrollmentId];
  await seed(courseId, classroomGroupId, [subjectId], 'ACTIVE', 2);
  await seed(courseId, randomUUID(), [subjectId], 'ACTIVE');
  const criteria = { courseId, classroomGroupId, subjectId, correlationId, sortKey: 1 };
  for (const offset of [0, 1]) {
    const result = await facade.getEnrollmentSnapshotsForReport({ ...criteria, offset, limit: 1 });
    expect(result.totalCount).toBe(2);
    expect(result.enrollments.map((entry) => entry.enrollmentId)).toEqual([matching[offset]]);
  }
  await expect(facade.getEnrollmentSnapshotsForReport({ ...criteria, offset: 2, limit: 250 })).resolves.toEqual({ enrollments: [], totalCount: 2 });
  await expect(facade.getEnrollmentSnapshotsForReport({ ...criteria, offset: 0, limit: 251 })).rejects.toThrow('limit');
});
