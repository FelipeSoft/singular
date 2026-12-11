import { describe, expect, it } from 'vitest';
import { version } from 'uuid';
import { Enrollment } from './enrollment';
import type { EnrollmentStatus } from './enrollment-status';

const input = { studentId: 'student', courseId: 'course', classroomGroupId: 'classroom', subjectIds: ['a', 'b'], sortKey: 1 };
const create = (status: EnrollmentStatus = 'PENDING') => {
  const enrollment = Enrollment.create(input);
  return Enrollment.with({ ...enrollment.toSnapshot(), status });
};
const events = (enrollment: Enrollment) => enrollment.domainEvents.map((event) => event.type);

describe('Enrollment', () => {
  it('UT-ENR-01 creates a PENDING enrollment and copies mutable snapshot data', () => {
    const enrollment = Enrollment.create(input);
    expect(version(enrollment.enrollmentId)).toBe(7);
    expect(enrollment.toSnapshot()).toMatchObject({ ...input, status: 'PENDING', statusReason: null, lockRequest: null,
      createdAt: expect.any(Date), updatedAt: expect.any(Date) });
    expect(events(enrollment)).toEqual(['EnrollmentCreated']);
    const snapshot = enrollment.toSnapshot();
    snapshot.subjectIds.pop();
    snapshot.createdAt.setTime(0);
    expect(enrollment.subjectIds).toEqual(['a', 'b']);
    expect(enrollment.createdAt.getTime()).toBeGreaterThan(0);
    for (const subjectIds of [[], ['a', 'a']]) expect(() => Enrollment.create({ ...input, subjectIds })).toThrow();
  });

  it('UT-ENR-02 activates only PENDING enrollments', () => {
    const enrollment = create();
    enrollment.activate();
    expect(enrollment.status).toBe('ACTIVE');
    expect(events(enrollment)).toEqual(['EnrollmentActivated']);
    expect(() => enrollment.activate()).toThrow();
  });

  it('UT-ENR-03 enforces supported states, unique subjects and the last subject', () => {
    for (const status of ['PENDING', 'ACTIVE'] as const) {
      const enrollment = create(status);
      expect(() => enrollment.addSubject('a')).toThrow();
      expect(() => enrollment.removeSubject('other')).toThrow();
      enrollment.removeSubject('b');
      expect(() => enrollment.removeSubject('a')).toThrow();
      enrollment.addSubject('c');
      expect(enrollment.subjectIds).toEqual(['a', 'c']);
    }
    for (const status of ['LOCKED', 'CANCELED', 'COMPLETED', 'FAILED'] as const) {
      const enrollment = create(status);
      expect(() => enrollment.addSubject('c')).toThrow();
      expect(() => enrollment.removeSubject('a')).toThrow();
      expect(enrollment.subjectIds).toEqual(input.subjectIds);
    }
  });

  it('UT-ENR-04 locks and reactivates while enforcing transitions', () => {
    expect(() => create().lock()).toThrow();
    const enrollment = create('ACTIVE');
    expect(() => enrollment.lock('   ')).toThrow();
    expect(enrollment.status).toBe('ACTIVE');
    enrollment.lock('Pause');
    expect(enrollment.toSnapshot()).toMatchObject({ status: 'LOCKED', statusReason: 'Pause' });
    enrollment.reactivate();
    expect(enrollment.toSnapshot()).toMatchObject({ status: 'ACTIVE', statusReason: null });
    expect(events(enrollment)).toEqual(['EnrollmentLocked', 'EnrollmentActivated']);
  });

  it('UT-ENR-05 cancels nonterminal states with a nonblank reason', () => {
    for (const status of ['PENDING', 'ACTIVE', 'LOCKED'] as const) {
      const enrollment = create(status);
      for (const reason of ['', '   ']) expect(() => enrollment.cancel(reason)).toThrow();
      expect(enrollment.status).toBe(status);
      enrollment.cancel('Bye');
      expect(enrollment.toSnapshot()).toMatchObject({ status: 'CANCELED', statusReason: 'Bye' });
      expect(events(enrollment)).toEqual(['EnrollmentCanceled']);
    }
  });

  it('UT-ENR-06 allows closure only from ACTIVE and enforces terminal states', () => {
    for (const status of ['PENDING', 'LOCKED', 'CANCELED', 'FAILED', 'COMPLETED'] as const) {
      const enrollment = create(status);
      expect(() => enrollment.complete()).toThrow();
      expect(() => enrollment.fail()).toThrow();
    }
    for (const status of ['CANCELED', 'FAILED', 'COMPLETED'] as const) {
      const terminal = create(status);
      expect(() => terminal.cancel('Bye')).toThrow();
      expect(() => terminal.activate()).toThrow();
      expect(() => terminal.reactivate()).toThrow();
      expect(() => terminal.lock()).toThrow();
    }
    const completed = create('ACTIVE');
    completed.complete();
    expect(completed.status).toBe('COMPLETED');
    expect(events(completed)).toEqual(['EnrollmentCompleted']);
    const failed = create('ACTIVE');
    failed.fail();
    expect(failed.status).toBe('FAILED');
    expect(events(failed)).toEqual(['EnrollmentFailed']);
  });

  it('UT-ENR-07 validates, decides and replaces a lock request', () => {
    const enrollment = create('ACTIVE');
    const requestedAt = new Date();
    for (const reason of ['', '  ', 'ab', 'a'.repeat(501)]) expect(() => enrollment.requestLock(reason, requestedAt)).toThrow();
    for (const status of ['PENDING', 'LOCKED', 'CANCELED', 'COMPLETED', 'FAILED'] as const) {
      expect(() => create(status).requestLock('pause', requestedAt)).toThrow();
    }
    expect(() => enrollment.cancelLockRequest('student')).toThrow();
    expect(() => enrollment.approveLockRequest('staff')).toThrow();
    expect(() => enrollment.rejectLockRequest('staff', 'denied')).toThrow();
    enrollment.requestLock(' abc ', requestedAt);
    expect(enrollment.lockRequest).toMatchObject({ status: 'PENDING', reason: 'abc', requestedAt });
    expect(enrollment.status).toBe('ACTIVE');
    expect(() => enrollment.requestLock('another', requestedAt)).toThrow();
    enrollment.cancelLockRequest('student');
    expect(enrollment.lockRequest).toMatchObject({ status: 'CANCELED', decidedById: 'student' });
    enrollment.requestLock('a'.repeat(500), requestedAt);
    expect(() => enrollment.rejectLockRequest('staff', '  ')).toThrow();
    enrollment.rejectLockRequest('staff', 'Denied');
    expect(enrollment.toSnapshot()).toMatchObject({ status: 'ACTIVE', lockRequest: { status: 'REJECTED', response: 'Denied' } });
    enrollment.requestLock('last', requestedAt);
    enrollment.approveLockRequest('staff');
    expect(enrollment.toSnapshot()).toMatchObject({ status: 'LOCKED', statusReason: 'last', lockRequest: { status: 'APPROVED' } });
    expect(events(enrollment)).toEqual(['EnrollmentLockRequested', 'EnrollmentLockRequestCanceled', 'EnrollmentLockRequested',
      'EnrollmentLockRequestRejected', 'EnrollmentLockRequested', 'EnrollmentLockRequestApproved', 'EnrollmentLocked']);
    enrollment.reactivate();
    enrollment.requestLock('again', requestedAt);
    expect(enrollment.lockRequest).toMatchObject({ status: 'PENDING', reason: 'again', decidedAt: null });
  });

  it('UT-ENR-07 also decides any pending request on a direct transition', () => {
    const locked = create('ACTIVE');
    locked.requestLock('pause', new Date());
    locked.lock('Direct lock', 'staff');
    expect(locked.lockRequest).toMatchObject({ status: 'APPROVED', decidedById: 'staff' });
    expect(locked.domainEvents).toContainEqual(expect.objectContaining({ type: 'EnrollmentLockRequestApproved', previousStatus: 'ACTIVE', newStatus: 'LOCKED' }));
    for (const conclude of [(enrollment: Enrollment) => enrollment.cancel('Bye'), (enrollment: Enrollment) => enrollment.complete(),
      (enrollment: Enrollment) => enrollment.fail()]) {
      const enrollment = create('ACTIVE');
      enrollment.requestLock('pause', new Date());
      conclude(enrollment);
      expect(enrollment.lockRequest).toMatchObject({ status: 'CANCELED', decidedAt: expect.any(Date) });
      expect(events(enrollment)).toContain('EnrollmentLockRequestCanceled');
    }
  });
});
