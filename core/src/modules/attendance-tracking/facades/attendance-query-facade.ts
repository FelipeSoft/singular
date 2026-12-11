import { TransactionContext } from '../../../shared/transaction-context.js';
import {
  AbsenceJustificationProps,
  AbsenceJustificationStatus,
} from '../models/domain/absence-justification.js';
import { AttendanceStatus } from '../models/domain/attendance.js';
import { AttendancePolicy } from '../models/domain/attendance-policy.js';
import { AbsenceJustificationRepository } from '../models/repositories/absence-justification-repository.js';
import { AttendanceRepository } from '../models/repositories/attendance-repository.js';

export interface FindJustificationByIdempotencyKeyInput {
  idempotencyKey: string;
  correlationId: string;
}

export interface FindJustificationForAttendanceInput {
  attendanceId: string;
  statuses: AbsenceJustificationStatus[];
  correlationId: string;
}

export interface FindJustificationPageInput {
  page: number;
  limit: number;
  status?: AbsenceJustificationStatus;
  memberId?: string;
  lessonId?: string;
  correlationId: string;
}

export interface AbsenceJustificationSummary {
  absenceJustificationId: string;
  attendanceId: string;
  lessonId: string;
  memberId: string;
  attendanceStatus: AttendanceStatus;
  status: AbsenceJustificationStatus;
  reason: string;
  response: string | null;
  fileId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface JustificationPage {
  items: AbsenceJustificationSummary[];
  total: number;
}

export interface CalculateAttendancePercentageInput {
  memberId: string;
  lessonIds: string[];
  correlationId: string;
}

export interface CalculateAttendancePercentageOutput {
  totalRecords: number;
  presentCount: number;
  absentCount: number;
  partialAbsenceCount: number;
  excusedAbsenceCount: number;
  pendingCount: number;
  attendancePercentage: number;
}

export class AttendanceQueryFacade {
  private readonly attendanceRepository: AttendanceRepository;
  private readonly absenceJustificationRepository: AbsenceJustificationRepository;

  public constructor(
    attendanceRepository: AttendanceRepository,
    absenceJustificationRepository: AbsenceJustificationRepository,
  ) {
    this.attendanceRepository = attendanceRepository;
    this.absenceJustificationRepository = absenceJustificationRepository;
  }

  public async findJustificationByIdempotencyKey(
    input: FindJustificationByIdempotencyKeyInput,
    tx?: TransactionContext,
  ): Promise<AbsenceJustificationProps | null> {
    return this.absenceJustificationRepository.findByIdempotencyKey(input.idempotencyKey, tx);
  }

  public async findJustificationForAttendance(
    input: FindJustificationForAttendanceInput,
    tx?: TransactionContext,
  ): Promise<AbsenceJustificationProps | null> {
    return this.absenceJustificationRepository.findByAttendanceAndStatuses(
      input.attendanceId,
      input.statuses,
      tx,
    );
  }

  public async findJustificationPage(
    input: FindJustificationPageInput,
    tx?: TransactionContext,
  ): Promise<JustificationPage> {
    return this.absenceJustificationRepository.findPage(
      {
        page: input.page,
        limit: input.limit,
        ...(input.status !== undefined && { status: input.status }),
        ...(input.memberId !== undefined && { memberId: input.memberId }),
        ...(input.lessonId !== undefined && { lessonId: input.lessonId }),
      },
      tx,
    );
  }

  public async calculateAttendancePercentage(
    input: CalculateAttendancePercentageInput,
    tx?: TransactionContext,
  ): Promise<CalculateAttendancePercentageOutput> {
    const records = await this.attendanceRepository.findByMemberAndLessonIds(
      input.memberId,
      input.lessonIds,
      tx,
    );
    const statuses = records.map((r) => r.status);
    return AttendancePolicy.calculatePercentage(statuses);
  }
}