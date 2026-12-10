import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test-support/test-database';
import { Enrollment } from '../domain/enrollment';
import { DrizzleORMEnrollmentRepository } from './drizzle-enrollment-repository';
import type { EnrollmentAuditMetadata } from './enrollment-repository';
import { enrollmentEvents, enrollments } from './schema';

let database: TestDatabase;
let repository: DrizzleORMEnrollmentRepository;

beforeAll(async () => {
  database = await createTestDatabase();
  repository = new DrizzleORMEnrollmentRepository(database.db);
});
afterAll(async () => database?.dispose());

const newEnrollment = () => Enrollment.create({
  studentId: randomUUID(), courseId: randomUUID(), classroomGroupId: randomUUID(), subjectIds: [randomUUID()], sortKey: 1,
});
const audit = (overrides: Partial<EnrollmentAuditMetadata> = {}): EnrollmentAuditMetadata => ({
  actorId: randomUUID(), correlationId: randomUUID(), idempotencyKey: randomUUID(),
  commandType: 'create', primaryEvent: 'EnrollmentCreated', ...overrides,
});

describe('DrizzleORMEnrollmentRepository', () => {
  it('IT-DB-01 rehydrates the complete snapshot including a decided lock request', async () => {
    const enrollment = newEnrollment();
    const creation = audit();
    await repository.create(enrollment, creation);
    expect((await repository.findByIdempotencyKey(creation.idempotencyKey))?.toSnapshot()).toEqual(enrollment.toSnapshot());

    const active = (await repository.findById(enrollment.enrollmentId))!;
    active.activate();
    active.requestLock('Requested pause', new Date());
    await repository.save(active);
    const approved = (await repository.findById(enrollment.enrollmentId))!;
    approved.approveLockRequest(randomUUID(), 'Confirmed');
    const approval = audit({ commandType: 'approve-lock-request', primaryEvent: 'EnrollmentLockRequestApproved' });
    await repository.save(approved, approval);
    expect((await repository.findById(enrollment.enrollmentId))?.toSnapshot()).toEqual(approved.toSnapshot());
    const events = await database.db.select().from(enrollmentEvents).where(eq(enrollmentEvents.idempotencyKey, approval.idempotencyKey));
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ eventType: 'EnrollmentLockRequestApproved', commandEvent: true, newStatus: 'LOCKED' }),
      expect.objectContaining({ eventType: 'EnrollmentLocked', commandEvent: false, newStatus: 'LOCKED' }),
    ]));
    expect(events).toHaveLength(2);
  });

  it('IT-DB-02 enforces duplicate combinations, preserves targets and rolls back status and audit together', async () => {
    const original = newEnrollment();
    const originalAudit = audit();
    await repository.create(original, originalAudit);
    const copy = Enrollment.create(original.toSnapshot());
    await expect(repository.create(copy, originalAudit)).resolves.toMatchObject({ enrollmentId: original.enrollmentId });
    await expect(repository.create(copy, audit())).rejects.toMatchObject({ code: 'ENROLLMENT_DUPLICATE_IN_TERM' });
    const differentClassroom = Enrollment.create({ ...original.toSnapshot(), classroomGroupId: randomUUID() });
    await expect(repository.create(differentClassroom, originalAudit)).rejects.toMatchObject({ code: 'ENROLLMENT_IDEMPOTENCY_KEY_CONFLICT' });
    await repository.create(differentClassroom, audit());

    const activation = audit({ commandType: 'activate', primaryEvent: 'EnrollmentActivated' });
    await expect(repository.withTransaction(async (tx) => {
      const enrollment = (await repository.findByIdForUpdate(original.enrollmentId, tx))!;
      enrollment.activate();
      await repository.save(enrollment, activation, tx);
      throw new Error('rollback');
    })).rejects.toThrow('rollback');
    expect((await repository.findById(original.enrollmentId))?.status).toBe('PENDING');
    expect(await database.db.select().from(enrollmentEvents).where(eq(enrollmentEvents.idempotencyKey, activation.idempotencyKey))).toEqual([]);
  });

  it('IT-ENR-01 refuses a PENDING lock request on a non-ACTIVE enrollment at the database boundary', async () => {
    const enrollment = newEnrollment();
    await repository.create(enrollment, audit());
    await expect(database.db.update(enrollments).set({
      lockRequestStatus: 'PENDING', lockRequestReason: 'pause', lockRequestedAt: new Date(),
    }).where(eq(enrollments.enrollmentId, enrollment.enrollmentId))).rejects.toMatchObject({
      cause: { code: '23514', constraint: 'chk_enrollments_lock_request_pending_active' },
    });
    expect((await repository.findById(enrollment.enrollmentId))?.lockRequest).toBeNull();
  });
});
