import { TransactionContext } from '../../../../shared/transaction-context.js';
import { LessonsContract } from '../../../lessons/facades/lessons-contract.js';
import { AttendanceQueryFacade } from '../../facades/attendance-query-facade.js';
import { AbsenceJustificationStatus } from '../domain/absence-justification.js';
import { AttendanceStatus } from '../domain/attendance.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import { AbsenceJustificationRepository } from '../repositories/absence-justification-repository.js';
import { AttendanceRepository } from '../repositories/attendance-repository.js';

export interface ApproveAbsenceJustificationInput {
  idempotencyKey: string;
  absenceJustificationId: string;
  response?: string | null;
  referenceDate?: Date;
  actorUserId: string;
  correlationId: string;
}

export interface ApproveAbsenceJustificationOutput {
  absenceJustificationId: string;
  justificationStatus: AbsenceJustificationStatus;
  attendanceId: string;
  attendanceStatus: AttendanceStatus;
  attendancePercentage: number;
}

export class ApproveAbsenceJustificationService {
  private readonly attendanceRepository: AttendanceRepository;
  private readonly absenceJustificationRepository: AbsenceJustificationRepository;
  private readonly attendanceQueryFacade: AttendanceQueryFacade;
  private readonly lessonsFacade: LessonsContract;

  public constructor(params: {
    attendanceRepository: AttendanceRepository;
    absenceJustificationRepository: AbsenceJustificationRepository;
    attendanceQueryFacade: AttendanceQueryFacade;
    lessonsFacade: LessonsContract;
  }) {
    this.attendanceRepository = params.attendanceRepository;
    this.absenceJustificationRepository = params.absenceJustificationRepository;
    this.attendanceQueryFacade = params.attendanceQueryFacade;
    this.lessonsFacade = params.lessonsFacade;
  }

  public async execute(
    input: ApproveAbsenceJustificationInput,
  ): Promise<ApproveAbsenceJustificationOutput> {
    const normalizedResponse =
      input.response === undefined || input.response === null ? null : input.response.trim() || null;

    const existingEvent = await this.attendanceRepository.findEventByIdempotencyKey(
      input.idempotencyKey,
    );
    if (existingEvent) {
      const justification = await this.absenceJustificationRepository.findById(
        input.absenceJustificationId,
      );
      if (
        existingEvent.eventType !== 'ABSENCE_JUSTIFICATION_APPROVED' ||
        !justification ||
        justification.attendanceId !== existingEvent.attendanceId ||
        (justification.response ?? null) !== normalizedResponse
      ) {
        throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }

      const attendance = await this.attendanceRepository.findById(justification.attendanceId);
      if (!attendance) {
        throw AttendanceTrackingDomainError.attendanceNotFound(justification.attendanceId);
      }

      const lesson = await this.lessonsFacade.validateLessonForAttendance({
        lessonId: attendance.lessonId,
        correlationId: input.correlationId,
      });

      const taughtLessons =
        lesson.classroomGroupId && lesson.subjectId
          ? await this.lessonsFacade.listTaughtLessonIdsForClassroomSubject({
              classroomGroupId: lesson.classroomGroupId,
              subjectId: lesson.subjectId,
              correlationId: input.correlationId,
            })
          : { lessonIds: [attendance.lessonId] };

      const calc = await this.attendanceQueryFacade.calculateAttendancePercentage({
        memberId: attendance.memberId,
        lessonIds: taughtLessons.lessonIds,
        correlationId: input.correlationId,
      });

      return {
        absenceJustificationId: justification.absenceJustificationId,
        justificationStatus: justification.status,
        attendanceId: attendance.attendanceId,
        attendanceStatus: attendance.status,
        attendancePercentage: calc.attendancePercentage,
      };
    }

    const justification = await this.absenceJustificationRepository.findById(
      input.absenceJustificationId,
    );
    if (!justification) {
      throw AttendanceTrackingDomainError.justificationNotFound(input.absenceJustificationId);
    }

    const attendance = await this.attendanceRepository.findById(justification.attendanceId);
    if (!attendance) {
      throw AttendanceTrackingDomainError.attendanceNotFound(justification.attendanceId);
    }

    const now = input.referenceDate ?? new Date();
    const previousStatus = attendance.status;

    justification.approve(normalizedResponse, now);
    attendance.markAsExcusedAbsence(now);

    await this.attendanceRepository.withTransaction(async (tx: TransactionContext) => {
      await this.absenceJustificationRepository.update(justification, tx);
      await this.attendanceRepository.update(attendance, tx);
      await this.attendanceRepository.appendEvent(
        {
          attendanceId: attendance.attendanceId,
          eventType: 'ABSENCE_JUSTIFICATION_APPROVED',
          previousStatus,
          newStatus: attendance.status,
          reason: normalizedResponse,
          actorId: input.actorUserId,
          correlationId: input.correlationId,
          idempotencyKey: input.idempotencyKey,
          occurredAt: now,
        },
        tx,
      );
    });

    const lesson = await this.lessonsFacade.validateLessonForAttendance({
      lessonId: attendance.lessonId,
      correlationId: input.correlationId,
    });

    const taughtLessons =
      lesson.classroomGroupId && lesson.subjectId
        ? await this.lessonsFacade.listTaughtLessonIdsForClassroomSubject({
            classroomGroupId: lesson.classroomGroupId,
            subjectId: lesson.subjectId,
            correlationId: input.correlationId,
          })
        : { lessonIds: [attendance.lessonId] };

    const calc = await this.attendanceQueryFacade.calculateAttendancePercentage({
      memberId: attendance.memberId,
      lessonIds: taughtLessons.lessonIds,
      correlationId: input.correlationId,
    });

    return {
      absenceJustificationId: justification.absenceJustificationId,
      justificationStatus: justification.status,
      attendanceId: attendance.attendanceId,
      attendanceStatus: attendance.status,
      attendancePercentage: calc.attendancePercentage,
    };
  }
}