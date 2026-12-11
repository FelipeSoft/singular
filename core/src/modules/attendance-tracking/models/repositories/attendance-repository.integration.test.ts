import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, TestDatabase } from '../../../../test-support/test-database.js';
import { AbsenceJustification } from '../domain/absence-justification.js';
import { Attendance } from '../domain/attendance.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import { DrizzleAbsenceJustificationRepository } from './drizzle-absence-justification-repository.js';
import { DrizzleAttendanceRepository } from './drizzle-attendance-repository.js';
import { absenceJustifications, attendanceEvents, attendances } from './schema.js';

const LESSON_ID_1 = '0195a1b2-c3d4-7000-8000-000000000301';
const LESSON_ID_2 = '0195a1b2-c3d4-7000-8000-000000000302';
const MEMBER_ID_1 = '0195a1b2-c3d4-7000-8000-000000000011';
const FILE_ID_1 = '0195a1b2-c3d4-7000-8000-000000000951';
const ACTOR_ID_1 = '0195a1b2-c3d4-7000-8000-000000000099';

describe('Attendance & AbsenceJustification Repositories (IT-DB-01, IT-DB-02)', () => {
  let testDb: TestDatabase;
  let attendanceRepository: DrizzleAttendanceRepository;
  let justificationRepository: DrizzleAbsenceJustificationRepository;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    attendanceRepository = new DrizzleAttendanceRepository(testDb.db);
    justificationRepository = new DrizzleAbsenceJustificationRepository(testDb.db);
  });

  beforeEach(async () => {
    await testDb.db.delete(attendanceEvents);
    await testDb.db.delete(absenceJustifications);
    await testDb.db.delete(attendances);
  });

  afterAll(async () => {
    await testDb.dispose?.();
  });

  describe('IT-DB-01 — Round-trip de agregados', () => {
    it('deve persistir Attendance e AbsenceJustification via Drizzle e reidratar via .with() com igualdade total dos snapshots', async () => {
      const createdAt = new Date('2026-12-05T10:00:00.000Z');
      const recordedAt = new Date('2026-12-05T11:00:00.000Z');

      const attendance = Attendance.create({
        lessonId: LESSON_ID_1,
        memberId: MEMBER_ID_1,
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440001',
        now: createdAt,
      });
      await attendanceRepository.save(attendance);

      attendance.markAsAbsent(recordedAt);
      await attendanceRepository.update(attendance);

      const loadedAttendance = await attendanceRepository.findById(attendance.attendanceId);
      expect(loadedAttendance).not.toBeNull();
      expect(loadedAttendance!.toSnapshot()).toEqual(attendance.toSnapshot());

      const justification = attendance.justifyAbsent({
        fileId: FILE_ID_1,
        reason: 'Atestado médico odontológico.',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440002',
        now: recordedAt,
      });
      await justificationRepository.save(justification);

      const loadedJustification = await justificationRepository.findById(
        justification.absenceJustificationId,
      );
      expect(loadedJustification).not.toBeNull();
      expect(loadedJustification!.toSnapshot()).toEqual(justification.toSnapshot());

      const event = await attendanceRepository.appendEvent({
        attendanceId: attendance.attendanceId,
        eventType: 'ATTENDANCE_RECORDED',
        previousStatus: 'PENDING',
        newStatus: 'ABSENT',
        reason: null,
        actorId: ACTOR_ID_1,
        correlationId: '550e8400-e29b-41d4-a716-446655440010',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440003',
        occurredAt: recordedAt,
      });

      const foundEvent = await attendanceRepository.findEventByIdempotencyKey(
        '550e8400-e29b-41d4-a716-446655440003',
      );
      expect(foundEvent).toEqual(event);
    });
  });

  describe('IT-DB-02 — Restrições de unicidade no PostgreSQL', () => {
    it('deve rejeitar duplicidade de attendances(lesson_id, member_id) pela constraint uq_attendances_lesson_member', async () => {
      const first = Attendance.create({
        lessonId: LESSON_ID_1,
        memberId: MEMBER_ID_1,
      });
      await attendanceRepository.save(first);

      const duplicate = Attendance.create({
        lessonId: LESSON_ID_1,
        memberId: MEMBER_ID_1,
      });

      await expect(attendanceRepository.save(duplicate)).rejects.toSatisfy((err: unknown) => {
        const pgErr = ((err as { cause?: Record<string, unknown> })?.cause ?? err) as {
          code?: string;
          constraint?: string;
        };
        return pgErr.code === '23505' && pgErr.constraint === 'uq_attendances_lesson_member';
      });
    });

    it('deve identificar conflito de idempotência pelo nome da constraint uq_attendances_idempotency_key e uq_absence_justifications_idempotency_key', async () => {
      const sharedKey = '550e8400-e29b-41d4-a716-446655440020';
      const firstAttendance = Attendance.create({
        lessonId: LESSON_ID_1,
        memberId: MEMBER_ID_1,
        idempotencyKey: sharedKey,
      });
      await attendanceRepository.save(firstAttendance);

      const conflictingAttendance = Attendance.create({
        lessonId: LESSON_ID_2,
        memberId: MEMBER_ID_1,
        idempotencyKey: sharedKey,
      });

      await expect(attendanceRepository.save(conflictingAttendance)).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AttendanceTrackingDomainError &&
          err.code === 'ATTENDANCE_IDEMPOTENCY_KEY_CONFLICT' &&
          err.statusCode === 422,
      );

      firstAttendance.markAsAbsent();
      await attendanceRepository.update(firstAttendance);

      const justKey = '550e8400-e29b-41d4-a716-446655440021';
      const firstJustification = firstAttendance.justifyAbsent({
        fileId: null,
        reason: 'Motivo 1',
        idempotencyKey: justKey,
      });
      await justificationRepository.save(firstJustification);

      const secondJustification = AbsenceJustification.create({
        attendanceId: firstAttendance.attendanceId,
        fileId: null,
        reason: 'Motivo 2',
        idempotencyKey: justKey,
      });

      await expect(justificationRepository.save(secondJustification)).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AttendanceTrackingDomainError &&
          err.code === 'ATTENDANCE_IDEMPOTENCY_KEY_CONFLICT' &&
          err.statusCode === 422,
      );
    });

    it('deve impedir múltiplas justificativas PENDING ou APPROVED simultâneas para a mesma frequência (uq_absence_justifications_active_per_attendance)', async () => {
      const attendance = Attendance.create({
        lessonId: LESSON_ID_1,
        memberId: MEMBER_ID_1,
      });
      attendance.markAsAbsent();
      await attendanceRepository.save(attendance);

      const firstJustification = attendance.justifyAbsent({
        fileId: null,
        reason: 'Primeira justificativa',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440030',
      });
      await justificationRepository.save(firstJustification);

      const secondJustification = attendance.justifyAbsent({
        fileId: null,
        reason: 'Segunda justificativa concorrente',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440031',
      });

      await expect(justificationRepository.save(secondJustification)).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof AttendanceTrackingDomainError &&
          err.code === 'ATTENDANCE_PENDING_JUSTIFICATION_EXISTS' &&
          err.statusCode === 409,
      );
    });
  });
});