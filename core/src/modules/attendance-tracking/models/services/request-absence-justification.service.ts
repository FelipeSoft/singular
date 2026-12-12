import { HttpProblemError } from '../../../../shared/http/problem.js';
import { TransactionContext } from '../../../../shared/transaction-context.js';
import { LessonsContract } from '../../../lessons/facades/lessons-contract.js';
import { AttendanceQueryFacade } from '../../facades/attendance-query-facade.js';
import { AbsenceJustificationProps } from '../domain/absence-justification.js';
import { AttendancePolicy } from '../domain/attendance-policy.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import { AbsenceJustificationRepository } from '../repositories/absence-justification-repository.js';
import { AttendanceRepository } from '../repositories/attendance-repository.js';

export interface ConsumeFileUploadInput {
  fileId: string;
  purpose: 'ABSENCE_JUSTIFICATION';
  actorUserId: string;
  /** Perfil do usuário, usado se a reserva tiver vencido e for preciso criar outra (`410`). */
  actorRole: 'STUDENT' | 'ADMINISTRATIVE_STAFF' | 'COORDINATOR';
  correlationId: string;
}

export interface FileUploadConsumerContract {
  consumeUpload(input: ConsumeFileUploadInput, transaction?: TransactionContext): Promise<void>;
}

export interface RequestAbsenceJustificationInput {
  idempotencyKey: string;
  attendanceId: string;
  reason: string;
  fileId: string | null;
  referenceDate: Date;
  actorUserId: string;
  actorRole: 'STUDENT' | 'ADMINISTRATIVE_STAFF' | 'COORDINATOR';
  actorMemberId: string | null;
  correlationId: string;
}

export type RequestAbsenceJustificationOutput = AbsenceJustificationProps;

export class RequestAbsenceJustificationService {
  private readonly attendanceRepository: AttendanceRepository;
  private readonly absenceJustificationRepository: AbsenceJustificationRepository;
  private readonly attendanceQueryFacade: AttendanceQueryFacade;
  private readonly lessonsFacade: LessonsContract;
  private readonly fileUploadFacade: FileUploadConsumerContract;

  public constructor(params: {
    attendanceRepository: AttendanceRepository;
    absenceJustificationRepository: AbsenceJustificationRepository;
    attendanceQueryFacade: AttendanceQueryFacade;
    lessonsFacade: LessonsContract;
    fileUploadFacade: FileUploadConsumerContract;
  }) {
    this.attendanceRepository = params.attendanceRepository;
    this.absenceJustificationRepository = params.absenceJustificationRepository;
    this.attendanceQueryFacade = params.attendanceQueryFacade;
    this.lessonsFacade = params.lessonsFacade;
    this.fileUploadFacade = params.fileUploadFacade;
  }

  public async execute(
    input: RequestAbsenceJustificationInput,
  ): Promise<RequestAbsenceJustificationOutput> {
    const trimmedReason = input.reason.trim();
    const normalizedFileId = input.fileId ?? null;

    const existingByKey = await this.attendanceQueryFacade.findJustificationByIdempotencyKey({
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    });

    if (existingByKey) {
      if (
        existingByKey.attendanceId !== input.attendanceId ||
        existingByKey.reason !== trimmedReason ||
        existingByKey.fileId !== normalizedFileId
      ) {
        throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      return existingByKey;
    }

    const attendance = await this.attendanceRepository.findById(input.attendanceId);
    if (!attendance) {
      throw AttendanceTrackingDomainError.attendanceNotFound(input.attendanceId);
    }

    if (input.actorRole === 'STUDENT') {
      if (!input.actorMemberId || attendance.memberId !== input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You can only submit absence justifications for your own attendance records.',
        );
      }
    }

    if (attendance.status !== 'ABSENT' && attendance.status !== 'PARTIAL_ABSENCE') {
      throw AttendanceTrackingDomainError.pendingJustificationExists(attendance.attendanceId);
    }

    const activeJustification = await this.attendanceQueryFacade.findJustificationForAttendance({
      attendanceId: attendance.attendanceId,
      statuses: ['PENDING', 'APPROVED'],
      correlationId: input.correlationId,
    });
    if (activeJustification) {
      throw AttendanceTrackingDomainError.pendingJustificationExists(attendance.attendanceId);
    }

    const lesson = await this.lessonsFacade.validateLessonForAttendance({
      lessonId: attendance.lessonId,
      correlationId: input.correlationId,
    });

    if (!lesson.exists || !lesson.scheduledFor) {
      throw AttendanceTrackingDomainError.attendanceNotFound(attendance.lessonId);
    }

    AttendancePolicy.assertJustificationSubmissionWithinDeadline({
      actorRole: input.actorRole,
      lessonDate: lesson.scheduledFor,
      referenceDate: input.referenceDate,
    });

    const justification = attendance.justifyAbsent({
      fileId: normalizedFileId,
      reason: trimmedReason,
      idempotencyKey: input.idempotencyKey,
      now: input.referenceDate,
    });

    await this.absenceJustificationRepository.withTransaction(async (tx: TransactionContext) => {
      if (normalizedFileId) {
        await this.fileUploadFacade.consumeUpload(
          {
            fileId: normalizedFileId,
            purpose: 'ABSENCE_JUSTIFICATION',
            actorUserId: input.actorUserId,
            actorRole: input.actorRole,
            correlationId: input.correlationId,
          },
          tx,
        );
      }

      await this.absenceJustificationRepository.save(justification, tx);
    });

    return justification.toSnapshot();
  }
}