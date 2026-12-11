import { HttpProblemError } from '../../../../shared/http/problem.js';
import { TransactionContext } from '../../../../shared/transaction-context.js';
import { LessonsContract } from '../../../lessons/facades/lessons-contract.js';
import { AttendanceQueryFacade } from '../../facades/attendance-query-facade.js';
import { AttendanceStatus } from '../domain/attendance.js';
import { AttendancePolicy } from '../domain/attendance-policy.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import { AttendanceRepository } from '../repositories/attendance-repository.js';

export type RectifiedAttendanceStatus = Exclude<AttendanceStatus, 'PENDING' | 'EXCUSED_ABSENCE'>;

export interface UpdateAttendanceInput {
  idempotencyKey: string;
  attendanceId: string;
  newStatus: RectifiedAttendanceStatus;
  reason: string;
  specialAuthorization?: boolean;
  referenceDate: Date;
  actorUserId: string;
  actorRole: 'TEACHER' | 'COORDINATOR';
  actorMemberId: string | null;
  correlationId: string;
}

export interface UpdateAttendanceOutput {
  attendanceId: string;
  previousStatus: AttendanceStatus;
  currentStatus: AttendanceStatus;
  attendancePercentage: number;
}

export class UpdateAttendanceService {
  private readonly attendanceRepository: AttendanceRepository;
  private readonly lessonsFacade: LessonsContract;
  private readonly attendanceQueryFacade: AttendanceQueryFacade;

  public constructor(params: {
    attendanceRepository: AttendanceRepository;
    lessonsFacade: LessonsContract;
    attendanceQueryFacade: AttendanceQueryFacade;
  }) {
    this.attendanceRepository = params.attendanceRepository;
    this.lessonsFacade = params.lessonsFacade;
    this.attendanceQueryFacade = params.attendanceQueryFacade;
  }

  public async execute(input: UpdateAttendanceInput): Promise<UpdateAttendanceOutput> {
    const existingEvent = await this.attendanceRepository.findEventByIdempotencyKey(
      input.idempotencyKey,
    );
    if (existingEvent) {
      if (
        existingEvent.eventType !== 'ATTENDANCE_RECTIFIED' ||
        existingEvent.attendanceId !== input.attendanceId ||
        existingEvent.newStatus !== input.newStatus ||
        (existingEvent.reason ?? '') !== input.reason.trim()
      ) {
        throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }

      const current = await this.attendanceRepository.findById(input.attendanceId);
      if (!current) {
        throw AttendanceTrackingDomainError.attendanceNotFound(input.attendanceId);
      }

      const lesson = await this.lessonsFacade.validateLessonForAttendance({
        lessonId: current.lessonId,
        correlationId: input.correlationId,
      });

      const taughtLessons =
        lesson.classroomGroupId && lesson.subjectId
          ? await this.lessonsFacade.listTaughtLessonIdsForClassroomSubject({
              classroomGroupId: lesson.classroomGroupId,
              subjectId: lesson.subjectId,
              correlationId: input.correlationId,
            })
          : { lessonIds: [current.lessonId] };

      const calc = await this.attendanceQueryFacade.calculateAttendancePercentage({
        memberId: current.memberId,
        lessonIds: taughtLessons.lessonIds,
        correlationId: input.correlationId,
      });

      return {
        attendanceId: current.attendanceId,
        previousStatus: existingEvent.previousStatus ?? current.status,
        currentStatus: current.status,
        attendancePercentage: calc.attendancePercentage,
      };
    }

    const attendance = await this.attendanceRepository.findById(input.attendanceId);
    if (!attendance) {
      throw AttendanceTrackingDomainError.attendanceNotFound(input.attendanceId);
    }

    if (attendance.status === 'PENDING' || attendance.status === 'EXCUSED_ABSENCE') {
      throw AttendanceTrackingDomainError.invalidAttendanceTransition(
        attendance.status,
        input.newStatus,
      );
    }

    const pendingJustification = await this.attendanceQueryFacade.findJustificationForAttendance({
      attendanceId: attendance.attendanceId,
      statuses: ['PENDING'],
      correlationId: input.correlationId,
    });
    if (pendingJustification) {
      throw AttendanceTrackingDomainError.pendingJustificationExists(attendance.attendanceId);
    }

    const lesson = await this.lessonsFacade.validateLessonForAttendance({
      lessonId: attendance.lessonId,
      correlationId: input.correlationId,
    });

    if (!lesson.exists || !lesson.classroomGroupId || !lesson.subjectId || !lesson.scheduledFor) {
      throw AttendanceTrackingDomainError.attendanceNotFound(attendance.lessonId);
    }

    if (input.actorRole === 'TEACHER') {
      if (!input.actorMemberId || lesson.teacherId !== input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to rectify this attendance record.',
        );
      }
    }

    AttendancePolicy.assertRectificationWithinDeadline({
      actorRole: input.actorRole,
      lessonDate: lesson.scheduledFor,
      referenceDate: input.referenceDate,
      ...(input.specialAuthorization === undefined
        ? {}
        : { specialAuthorization: input.specialAuthorization }),
    });

    const previousStatus = attendance.status;
    if (input.newStatus === 'PRESENT') {
      attendance.markAsPresent(input.referenceDate);
    } else if (input.newStatus === 'ABSENT') {
      attendance.markAsAbsent(input.referenceDate);
    } else {
      attendance.markAsPartialAbsence(input.referenceDate);
    }

    await this.attendanceRepository.withTransaction(async (tx: TransactionContext) => {
      await this.attendanceRepository.update(attendance, tx);
      await this.attendanceRepository.appendEvent(
        {
          attendanceId: attendance.attendanceId,
          eventType: 'ATTENDANCE_RECTIFIED',
          previousStatus,
          newStatus: attendance.status,
          reason: input.reason.trim(),
          actorId: input.actorUserId,
          correlationId: input.correlationId,
          idempotencyKey: input.idempotencyKey,
          occurredAt: input.referenceDate,
        },
        tx,
      );
    });

    const taughtLessons = await this.lessonsFacade.listTaughtLessonIdsForClassroomSubject({
      classroomGroupId: lesson.classroomGroupId,
      subjectId: lesson.subjectId,
      correlationId: input.correlationId,
    });

    const calc = await this.attendanceQueryFacade.calculateAttendancePercentage({
      memberId: attendance.memberId,
      lessonIds: taughtLessons.lessonIds,
      correlationId: input.correlationId,
    });

    return {
      attendanceId: attendance.attendanceId,
      previousStatus,
      currentStatus: attendance.status,
      attendancePercentage: calc.attendancePercentage,
    };
  }
}