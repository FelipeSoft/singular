import { createHash } from 'node:crypto';
import { HttpProblemError } from '../../../../shared/http/problem.js';
import { TransactionContext } from '../../../../shared/transaction-context.js';
import { ActiveStudentEnrollmentContract } from '../../../enrollments/facades/enrollments-contract.js';
import { LessonsContract } from '../../../lessons/facades/lessons-contract.js';
import { AttendanceStatus } from '../domain/attendance.js';
import { AttendancePolicy } from '../domain/attendance-policy.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import { AttendanceRepository } from '../repositories/attendance-repository.js';

export type RecordedAttendanceStatus = Exclude<AttendanceStatus, 'PENDING' | 'EXCUSED_ABSENCE'>;

export interface RecordAttendanceItemInput {
  memberId: string;
  status: RecordedAttendanceStatus;
}

export interface RecordAttendanceInput {
  idempotencyKey: string;
  lessonId: string;
  records: RecordAttendanceItemInput[];
  referenceDate: Date;
  actorUserId: string;
  actorRole: 'TEACHER' | 'ADMINISTRATIVE_STAFF' | 'COORDINATOR';
  actorMemberId: string | null;
  correlationId: string;
}

export interface RecordAttendanceItemOutput {
  attendanceId: string;
  memberId: string;
  status: AttendanceStatus;
  attendancePercentage: number;
  belowMinimumAlert: boolean;
}

export interface RecordAttendanceOutput {
  lessonId: string;
  items: RecordAttendanceItemOutput[];
}

function deriveBatchEventIdempotencyKey(baseIdempotencyKey: string, index: number): string {
  if (index === 0) {
    return baseIdempotencyKey;
  }
  const hash = createHash('sha256')
    .update(`${baseIdempotencyKey}:${index}`)
    .digest('hex');
  const variant = ((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, '0');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-${variant}${hash.slice(18, 20)}-${hash.slice(20, 32)}`;
}

export class RecordAttendanceService {
  private readonly attendanceRepository: AttendanceRepository;
  private readonly lessonsFacade: LessonsContract;
  private readonly enrollmentsFacade: ActiveStudentEnrollmentContract;

  public constructor(params: {
    attendanceRepository: AttendanceRepository;
    lessonsFacade: LessonsContract;
    enrollmentsFacade: ActiveStudentEnrollmentContract;
  }) {
    this.attendanceRepository = params.attendanceRepository;
    this.lessonsFacade = params.lessonsFacade;
    this.enrollmentsFacade = params.enrollmentsFacade;
  }

  public async execute(input: RecordAttendanceInput): Promise<RecordAttendanceOutput> {
    const lesson = await this.lessonsFacade.validateLessonForAttendance({
      lessonId: input.lessonId,
      correlationId: input.correlationId,
    });

    if (!lesson.exists || !lesson.classroomGroupId || !lesson.subjectId || !lesson.scheduledFor) {
      throw AttendanceTrackingDomainError.attendanceNotFound(input.lessonId);
    }

    if (!lesson.isTaught) {
      throw AttendanceTrackingDomainError.lessonNotTaught(input.lessonId);
    }

    if (input.actorRole === 'TEACHER') {
      if (!input.actorMemberId || lesson.teacherId !== input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to record attendance for this lesson.',
        );
      }
    }

    AttendancePolicy.assertRecordingWithinDeadline({
      lessonDate: lesson.scheduledFor,
      referenceDate: input.referenceDate,
    });

    const taughtLessons = await this.lessonsFacade.listTaughtLessonIdsForClassroomSubject({
      classroomGroupId: lesson.classroomGroupId,
      subjectId: lesson.subjectId,
      correlationId: input.correlationId,
    });

    const initialEvents = await this.attendanceRepository.findEventsByIdempotencyKey(
      input.idempotencyKey,
    );

    if (initialEvents.length > 0) {
      const firstEvent = initialEvents[0]!;
      if (firstEvent.eventType !== 'ATTENDANCE_RECORDED') {
        throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }

      const existingEvents = [...initialEvents];
      for (let idx = 1; idx < input.records.length; idx += 1) {
        const derivedKey = deriveBatchEventIdempotencyKey(input.idempotencyKey, idx);
        const batchEvents = await this.attendanceRepository.findEventsByIdempotencyKey(derivedKey);
        existingEvents.push(...batchEvents);
      }

      // Garante que não existam mais eventos gravados além do tamanho do payload atual
      const nextDerivedKey = deriveBatchEventIdempotencyKey(
        input.idempotencyKey,
        input.records.length,
      );
      const extraEvents = await this.attendanceRepository.findEventsByIdempotencyKey(nextDerivedKey);

      if (extraEvents.length > 0 || existingEvents.length !== input.records.length) {
        throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }

      const lessonAttendances = await this.attendanceRepository.findByLessonId(input.lessonId);
      const attendanceById = new Map(lessonAttendances.map((a) => [a.attendanceId, a]));

      const requestedByMember = new Map(input.records.map((r) => [r.memberId, r.status]));
      const replayItems: RecordAttendanceItemOutput[] = [];

      for (const evt of existingEvents) {
        const att = attendanceById.get(evt.attendanceId);
        if (!att) {
          throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
        }
        const expectedStatus = requestedByMember.get(att.memberId);
        if (!expectedStatus || evt.newStatus !== expectedStatus) {
          throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
        }

        const memberRecords = await this.attendanceRepository.findByMemberAndLessonIds(
          att.memberId,
          taughtLessons.lessonIds,
        );
        const breakdown = AttendancePolicy.calculatePercentage(
          memberRecords.map((r) => r.status),
        );

        replayItems.push({
          attendanceId: att.attendanceId,
          memberId: att.memberId,
          status: att.status,
          attendancePercentage: breakdown.attendancePercentage,
          belowMinimumAlert: AttendancePolicy.isBelowMinimum(breakdown.attendancePercentage),
        });
      }

      return {
        lessonId: input.lessonId,
        items: replayItems,
      };
    }

    for (const record of input.records) {
      const enrollmentCheck = await this.enrollmentsFacade.validateActiveStudentEnrollment({
        studentId: record.memberId,
        classroomGroupId: lesson.classroomGroupId,
        subjectId: lesson.subjectId,
        correlationId: input.correlationId,
      });

      if (!enrollmentCheck.hasActiveEnrollment) {
        throw AttendanceTrackingDomainError.ineligibleStudentEnrollment(
          record.memberId,
          input.lessonId,
        );
      }
    }

    return this.attendanceRepository.withTransaction(async (tx: TransactionContext) => {
      const outputItems: RecordAttendanceItemOutput[] = [];

      for (let idx = 0; idx < input.records.length; idx += 1) {
        const item = input.records[idx]!;
        const attendance = await this.attendanceRepository.findByLessonAndMember(
          input.lessonId,
          item.memberId,
          tx,
        );

        if (!attendance) {
          throw AttendanceTrackingDomainError.attendanceNotFound(
            `${input.lessonId}:${item.memberId}`,
          );
        }

        if (attendance.status !== 'PENDING') {
          throw AttendanceTrackingDomainError.invalidAttendanceTransition(
            attendance.status,
            item.status,
          );
        }

        const previousStatus = attendance.status;
        if (item.status === 'PRESENT') {
          attendance.markAsPresent(input.referenceDate);
        } else if (item.status === 'ABSENT') {
          attendance.markAsAbsent(input.referenceDate);
        } else {
          attendance.markAsPartialAbsence(input.referenceDate);
        }

        await this.attendanceRepository.update(attendance, tx);

        const eventIdempotencyKey = deriveBatchEventIdempotencyKey(input.idempotencyKey, idx);

        await this.attendanceRepository.appendEvent(
          {
            attendanceId: attendance.attendanceId,
            eventType: 'ATTENDANCE_RECORDED',
            previousStatus,
            newStatus: attendance.status,
            reason: null,
            actorId: input.actorUserId,
            correlationId: input.correlationId,
            idempotencyKey: eventIdempotencyKey,
            occurredAt: input.referenceDate,
          },
          tx,
        );

        const memberRecords = await this.attendanceRepository.findByMemberAndLessonIds(
          item.memberId,
          taughtLessons.lessonIds,
          tx,
        );
        const breakdown = AttendancePolicy.calculatePercentage(
          memberRecords.map((r) => r.status),
        );

        outputItems.push({
          attendanceId: attendance.attendanceId,
          memberId: item.memberId,
          status: attendance.status,
          attendancePercentage: breakdown.attendancePercentage,
          belowMinimumAlert: AttendancePolicy.isBelowMinimum(breakdown.attendancePercentage),
        });
      }

      return {
        lessonId: input.lessonId,
        items: outputItems,
      };
    });
  }
}