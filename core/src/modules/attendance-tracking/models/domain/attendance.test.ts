import { describe, expect, it } from 'vitest';
import { AbsenceJustification } from './absence-justification.js';
import { Attendance } from './attendance.js';
import {
  AttendancePolicy,
  DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE,
  STUDENT_JUSTIFICATION_DEADLINE_DAYS,
  TEACHER_ATTENDANCE_DEADLINE_HOURS,
} from './attendance-policy.js';
import { AttendanceTrackingDomainError } from './attendance-tracking-domain-error.js';

const LESSON_ID = '0195a1b2-c3d4-7000-8000-000000000300';
const MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000001';
const FILE_ID = '0195a1b2-c3d4-7000-8000-000000000950';

describe('Attendance & AbsenceJustification Domain (UT-ATT-01..05)', () => {
  describe('UT-ATT-01 — Registro inicial de chamada', () => {
    it('deve iniciar em PENDING com UUIDv7 e transitar para PRESENT, ABSENT ou PARTIAL_ABSENCE', () => {
      const createdAt = new Date('2026-12-05T10:00:00.000Z');
      const recordedAt = new Date('2026-12-05T10:30:00.000Z');

      const presentAttendance = Attendance.create({
        lessonId: LESSON_ID,
        memberId: MEMBER_ID,
        now: createdAt,
      });

      expect(presentAttendance.attendanceId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(presentAttendance.status).toBe('PENDING');
      expect(presentAttendance.lessonId).toBe(LESSON_ID);
      expect(presentAttendance.memberId).toBe(MEMBER_ID);

      presentAttendance.markAsPresent(recordedAt);
      expect(presentAttendance.status).toBe('PRESENT');
      expect(presentAttendance.updatedAt.toISOString()).toBe(recordedAt.toISOString());

      const absentAttendance = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      absentAttendance.markAsAbsent(recordedAt);
      expect(absentAttendance.status).toBe('ABSENT');

      const partialAttendance = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      partialAttendance.markAsPartialAbsence(recordedAt);
      expect(partialAttendance.status).toBe('PARTIAL_ABSENCE');
    });
  });

  describe('UT-ATT-02 — Retificação de chamada', () => {
    it('deve permitir alternar entre PRESENT, ABSENT e PARTIAL_ABSENCE', () => {
      const attendance = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });

      attendance.markAsAbsent();
      expect(attendance.status).toBe('ABSENT');

      attendance.markAsPartialAbsence();
      expect(attendance.status).toBe('PARTIAL_ABSENCE');

      attendance.markAsPresent();
      expect(attendance.status).toBe('PRESENT');

      attendance.markAsAbsent();
      expect(attendance.status).toBe('ABSENT');
    });

    it('deve proibir autotransição (X -> X) e qualquer alteração a partir de EXCUSED_ABSENCE', () => {
      const attendance = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      attendance.markAsPresent();

      expect(() => attendance.markAsPresent()).toThrowError(AttendanceTrackingDomainError);
      try {
        attendance.markAsPresent();
      } catch (err) {
        expect(err).toBeInstanceOf(AttendanceTrackingDomainError);
        expect((err as AttendanceTrackingDomainError).code).toBe('ATTENDANCE_INVALID_TRANSITION');
        expect((err as AttendanceTrackingDomainError).statusCode).toBe(409);
      }

      attendance.markAsAbsent();
      attendance.markAsExcusedAbsence();
      expect(attendance.status).toBe('EXCUSED_ABSENCE');

      expect(() => attendance.markAsPresent()).toThrowError(AttendanceTrackingDomainError);
      expect(() => attendance.markAsAbsent()).toThrowError(AttendanceTrackingDomainError);
      expect(() => attendance.markAsPartialAbsence()).toThrowError(AttendanceTrackingDomainError);
      expect(attendance.status).toBe('EXCUSED_ABSENCE');
    });
  });

  describe('UT-ATT-03 — Abertura de justificativa (justifyAbsent)', () => {
    it('deve criar AbsenceJustification PENDING apenas quando status for ABSENT ou PARTIAL_ABSENCE e reason não vazio', () => {
      const absent = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      absent.markAsAbsent();

      const justificationFromAbsent = absent.justifyAbsent({
        fileId: FILE_ID,
        reason: 'Atestado médico odontológico.',
      });

      expect(justificationFromAbsent.absenceJustificationId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(justificationFromAbsent.attendanceId).toBe(absent.attendanceId);
      expect(justificationFromAbsent.status).toBe('PENDING');
      expect(justificationFromAbsent.fileId).toBe(FILE_ID);
      expect(justificationFromAbsent.reason).toBe('Atestado médico odontológico.');
      expect(justificationFromAbsent.response).toBeNull();

      const partial = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      partial.markAsPartialAbsence();
      const justificationFromPartial = partial.justifyAbsent({
        fileId: null,
        reason: 'Atraso justificado no transporte público.',
      });
      expect(justificationFromPartial.status).toBe('PENDING');
      expect(justificationFromPartial.fileId).toBeNull();
    });

    it('deve rejeitar abertura de justificativa com reason vazio ou em PENDING, PRESENT e EXCUSED_ABSENCE', () => {
      const pending = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      expect(() => pending.justifyAbsent({ fileId: null, reason: 'Motivo' })).toThrowError(
        AttendanceTrackingDomainError,
      );

      const present = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      present.markAsPresent();
      expect(() => present.justifyAbsent({ fileId: null, reason: 'Motivo' })).toThrowError(
        AttendanceTrackingDomainError,
      );

      const excused = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      excused.markAsAbsent();
      excused.markAsExcusedAbsence();
      expect(() => excused.justifyAbsent({ fileId: null, reason: 'Motivo' })).toThrowError(
        AttendanceTrackingDomainError,
      );

      const absent = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      absent.markAsAbsent();
      expect(() => absent.justifyAbsent({ fileId: null, reason: '   ' })).toThrow();
    });
  });

  describe('UT-ATT-04 — Aprovação de justificativa (approve + markAsExcusedAbsence)', () => {
    it('deve transitar AbsenceJustification de PENDING para APPROVED e Attendance para EXCUSED_ABSENCE terminal', () => {
      const attendance = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      attendance.markAsAbsent();
      const justification = attendance.justifyAbsent({
        fileId: FILE_ID,
        reason: 'Consulta médica.',
      });

      justification.approve('Documento conferido.');
      attendance.markAsExcusedAbsence();

      expect(justification.status).toBe('APPROVED');
      expect(justification.response).toBe('Documento conferido.');
      expect(attendance.status).toBe('EXCUSED_ABSENCE');

      expect(() => justification.approve('Nova tentativa')).toThrowError(
        AttendanceTrackingDomainError,
      );
      expect(() => justification.reject('Tentativa de indeferir após aprovar')).toThrowError(
        AttendanceTrackingDomainError,
      );
      expect(() => attendance.markAsAbsent()).toThrowError(AttendanceTrackingDomainError);
    });
  });

  describe('UT-ATT-05 — Indeferimento de justificativa (reject)', () => {
    it('deve exigir response não vazio, transitar para REJECTED e manter Attendance inalterada', () => {
      const attendance = Attendance.create({ lessonId: LESSON_ID, memberId: MEMBER_ID });
      attendance.markAsPartialAbsence();
      const justification = attendance.justifyAbsent({
        fileId: FILE_ID,
        reason: 'Declaração sem assinatura.',
      });

      expect(() => justification.reject('   ')).toThrow();
      expect(justification.status).toBe('PENDING');

      justification.reject('Documento ilegível e sem assinatura.');
      expect(justification.status).toBe('REJECTED');
      expect(justification.response).toBe('Documento ilegível e sem assinatura.');
      expect(attendance.status).toBe('PARTIAL_ABSENCE');

      expect(() => justification.approve('Tentativa posterior')).toThrowError(
        AttendanceTrackingDomainError,
      );
      expect(() => justification.reject('Segunda rejeição')).toThrowError(
        AttendanceTrackingDomainError,
      );
    });
  });

  describe('AttendancePolicy — Cálculo de percentual e prazos regimentais', () => {
    it('deve calcular percentual ignorando PENDING, contando PARTIAL_ABSENCE como 0.5 e retornando 100 sem apurados', () => {
      const empty = AttendancePolicy.calculatePercentage(['PENDING', 'PENDING']);
      expect(empty.attendancePercentage).toBe(100);
      expect(empty.pendingCount).toBe(2);

      const mixed = AttendancePolicy.calculatePercentage([
        'PRESENT',
        'EXCUSED_ABSENCE',
        'PARTIAL_ABSENCE',
        'ABSENT',
        'PENDING',
      ]);
      // (1 + 1 + 0.5) / 4 = 2.5 / 4 = 62.5%
      expect(mixed.totalRecords).toBe(5);
      expect(mixed.pendingCount).toBe(1);
      expect(mixed.attendancePercentage).toBe(62.5);
      expect(
        AttendancePolicy.isBelowMinimum(
          mixed.attendancePercentage,
          DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE,
        ),
      ).toBe(true);
    });

    it('deve validar limites exatos de prazo de lançamento/retificação e envio de justificativa', () => {
      const lessonDate = new Date('2026-12-01T10:00:00.000Z');
      const exactTeacherLimit = new Date(
        lessonDate.getTime() + TEACHER_ATTENDANCE_DEADLINE_HOURS * 60 * 60 * 1000,
      );
      const afterTeacherLimit = new Date(exactTeacherLimit.getTime() + 1);

      expect(() =>
        AttendancePolicy.assertRecordingWithinDeadline({
          lessonDate,
          referenceDate: exactTeacherLimit,
        }),
      ).not.toThrow();

      expect(() =>
        AttendancePolicy.assertRecordingWithinDeadline({
          lessonDate,
          referenceDate: afterTeacherLimit,
        }),
      ).toThrowError(AttendanceTrackingDomainError);

      expect(() =>
        AttendancePolicy.assertRectificationWithinDeadline({
          actorRole: 'COORDINATOR',
          lessonDate,
          referenceDate: afterTeacherLimit,
        }),
      ).not.toThrow();

      const exactStudentLimit = new Date(
        lessonDate.getTime() + STUDENT_JUSTIFICATION_DEADLINE_DAYS * 24 * 60 * 60 * 1000,
      );
      const afterStudentLimit = new Date(exactStudentLimit.getTime() + 1);

      expect(() =>
        AttendancePolicy.assertJustificationSubmissionWithinDeadline({
          actorRole: 'STUDENT',
          lessonDate,
          referenceDate: exactStudentLimit,
        }),
      ).not.toThrow();

      expect(() =>
        AttendancePolicy.assertJustificationSubmissionWithinDeadline({
          actorRole: 'STUDENT',
          lessonDate,
          referenceDate: afterStudentLimit,
        }),
      ).toThrowError(AttendanceTrackingDomainError);

      expect(() =>
        AttendancePolicy.assertJustificationSubmissionWithinDeadline({
          actorRole: 'ADMINISTRATIVE_STAFF',
          lessonDate,
          referenceDate: afterStudentLimit,
        }),
      ).not.toThrow();
    });

    it('deve reidratar AbsenceJustification.with preservando snapshot', () => {
      const now = new Date('2026-12-05T12:00:00.000Z');
      const rehydrated = AbsenceJustification.with({
        absenceJustificationId: '0195a1b2-c3d4-7000-8000-000000000700',
        attendanceId: '0195a1b2-c3d4-7000-8000-000000000600',
        status: 'APPROVED',
        fileId: FILE_ID,
        reason: 'Motivo',
        response: 'Deferido',
        idempotencyKey: null,
        createdAt: now,
        updatedAt: now,
      });

      expect(rehydrated.toSnapshot()).toEqual({
        absenceJustificationId: '0195a1b2-c3d4-7000-8000-000000000700',
        attendanceId: '0195a1b2-c3d4-7000-8000-000000000600',
        status: 'APPROVED',
        fileId: FILE_ID,
        reason: 'Motivo',
        response: 'Deferido',
        idempotencyKey: null,
        createdAt: now,
        updatedAt: now,
      });
    });
  });
});