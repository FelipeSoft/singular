import { TransactionContext } from '../../../../shared/transaction-context.js';
import { LessonsContract } from '../../../lessons/facades/lessons-contract.js';
import { AttendanceQueryFacade } from '../../facades/attendance-query-facade.js';
import { AbsenceJustificationStatus } from '../domain/absence-justification.js';
import { AttendanceStatus } from '../domain/attendance.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import { AbsenceJustificationRepository } from '../repositories/absence-justification-repository.js';
import { AttendanceRepository } from '../repositories/attendance-repository.js';

export interface RejectAbsenceJustificationInput {
  idempotencyKey: string;
  absenceJustificationId: string;
  response: string;
  referenceDate?: Date;
  actorUserId: string;
  correlationId: string;
}

export interface RejectAbsenceJustificationOutput {
  absenceJustificationId: string;
  justificationStatus: AbsenceJustificationStatus;
  attendanceId: string;
  attendanceStatus: AttendanceStatus;
}

export class RejectAbsenceJustificationService {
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
    input: RejectAbsenceJustificationInput,
  ): Promise<RejectAbsenceJustificationOutput> {
    const trimmedResponse = input.response.trim();

    const existingEvent = await this.attendanceRepository.findEventByIdempotencyKey(
      input.idempotencyKey,
    );
    if (existingEvent) {
      const justification = await this.absenceJustificationRepository.findById(
        input.absenceJustificationId,
      );
      if (
        existingEvent.eventType !== 'ABSENCE_JUSTIFICATION_REJECTED' ||
        !justification ||
        justification.attendanceId !== existingEvent.attendanceId ||
        (justification.response ?? '') !== trimmedResponse
      ) {
        throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }

      const attendance = await this.attendanceRepository.findById(justification.attendanceId);
      if (!attendance) {
        throw AttendanceTrackingDomainError.attendanceNotFound(justification.attendanceId);
      }

      return {
        absenceJustificationId: justification.absenceJustificationId,
        justificationStatus: justification.status,
        attendanceId: attendance.attendanceId,
        attendanceStatus: attendance.status,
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
    justification.reject(trimmedResponse, now);

    await this.attendanceRepository.withTransaction(async (tx: TransactionContext) => {
      await this.absenceJustificationRepository.update(justification, tx);
      await this.attendanceRepository.appendEvent(
        {
          attendanceId: attendance.attendanceId,
          eventType: 'ABSENCE_JUSTIFICATION_REJECTED',
          previousStatus: attendance.status,
          newStatus: attendance.status,
          reason: trimmedResponse,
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

    if (lesson.classroomGroupId && lesson.subjectId) {
      const taughtLessons = await this.lessonsFacade.listTaughtLessonIdsForClassroomSubject({
        classroomGroupId: lesson.classroomGroupId,
        subjectId: lesson.subjectId,
        correlationId: input.correlationId,
      });

      await this.attendanceQueryFacade.calculateAttendancePercentage({
        memberId: attendance.memberId,
        lessonIds: taughtLessons.lessonIds,
        correlationId: input.correlationId,
      });
    }

    return {
      absenceJustificationId: justification.absenceJustificationId,
      justificationStatus: justification.status,
      attendanceId: attendance.attendanceId,
      attendanceStatus: attendance.status,
    };
  }
}