import { describe, expect, it } from 'vitest';
import { ClassroomGroup } from './classroom-group.js';

describe('ClassroomGroup domain (UT-CAT-03, UT-CAT-04)', () => {
  const courseId = '0195a1b2-c3d4-7000-8000-000000000010';
  const subjectId = '0195a1b2-c3d4-7000-8000-000000000101';
  const teacherId = '0195a1b2-c3d4-7000-8000-000000000005';

  it('UT-CAT-03: reserves and releases seats with version increment and enforces capacity boundaries', () => {
    const group = ClassroomGroup.create({
      courseId,
      academicTerm: '2026.1',
      sortKey: 1,
      maxCapacity: 2,
    });

    expect(group.status).toBe('OPEN');
    expect(group.enrolledCount).toBe(0);
    expect(group.availableSeats).toBe(2);
    expect(group.version).toBe(1);

    expect(() => group.releaseSeat()).toThrow();
    expect(group.enrolledCount).toBe(0);
    expect(group.version).toBe(1);

    group.reserveSeat();
    expect(group.enrolledCount).toBe(1);
    expect(group.availableSeats).toBe(1);
    expect(group.version).toBe(2);

    group.reserveSeat();
    expect(group.enrolledCount).toBe(2);
    expect(group.availableSeats).toBe(0);
    expect(group.version).toBe(3);

    expect(() => group.reserveSeat()).toThrow();
    expect(group.enrolledCount).toBe(2);
    expect(group.version).toBe(3);

    group.releaseSeat();
    expect(group.enrolledCount).toBe(1);
    expect(group.availableSeats).toBe(1);
    expect(group.version).toBe(4);
  });

  it('UT-CAT-04: enforces valid classroom lifecycle transitions and blocks invalid ones', () => {
    const group = ClassroomGroup.create({
      courseId,
      academicTerm: '2026.1',
      sortKey: 1,
      maxCapacity: 30,
    });

    expect(() => group.close()).toThrowError(
      expect.objectContaining({ code: 'ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION' }),
    );
    expect(group.status).toBe('OPEN');

    expect(() => group.startClasses()).toThrowError(
      expect.objectContaining({ code: 'ACADEMIC_CATALOG_CLASSROOM_TRANSITION_BLOCKED' }),
    );
    expect(group.status).toBe('OPEN');

    group.offerSubject(subjectId, teacherId, 'SEG 08:00-09:40');
    group.startClasses();
    expect(group.status).toBe('IN_PROGRESS');

    expect(() => group.startClasses()).toThrowError(
      expect.objectContaining({ code: 'ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION' }),
    );
    expect(() => group.cancel()).toThrowError(
      expect.objectContaining({ code: 'ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION' }),
    );

    group.close();
    expect(group.status).toBe('CLOSED');

    expect(() => group.close()).toThrowError(
      expect.objectContaining({ code: 'ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION' }),
    );

    const canceledGroup = ClassroomGroup.create({
      courseId,
      academicTerm: '2026.1',
      sortKey: 2,
      maxCapacity: 25,
    });
    canceledGroup.cancel();
    expect(canceledGroup.status).toBe('CANCELED');
    expect(() => canceledGroup.startClasses()).toThrowError(
      expect.objectContaining({ code: 'ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION' }),
    );
  });
});