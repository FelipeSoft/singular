import { TransactionContext } from '../../../shared/transaction-context.js';
import { Attendance } from '../models/domain/attendance.js';
import {
  AttendancePolicy,
  DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE,
} from '../models/domain/attendance-policy.js';
import { AttendanceTrackingDomainError } from '../models/domain/attendance-tracking-domain-error.js';
import { AttendanceRepository } from '../models/repositories/attendance-repository.js';
import {
  AttendanceTrackingContract,
  CancelLessonAttendancePendenciesInput,
  CancelLessonAttendancePendenciesOutput,
  EvaluateEnrollmentAttendanceClosureInput,
  EvaluateEnrollmentAttendanceClosureOutput,
  GetAttendanceRecordsForReportInput,
  GetAttendanceRecordsForReportOutput,
  InitializeLessonAttendanceInput,
  InitializeLessonAttendanceOutput,
} from './attendance-tracking-contract.js';

const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

export class AttendanceTrackingFacade implements AttendanceTrackingContract {
  private readonly attendanceRepository: AttendanceRepository;

  public constructor(attendanceRepository: AttendanceRepository) {
    this.attendanceRepository = attendanceRepository;
  }

  public async evaluateEnrollmentAttendanceClosure(
    input: EvaluateEnrollmentAttendanceClosureInput,
    transaction?: TransactionContext,
  ): Promise<EvaluateEnrollmentAttendanceClosureOutput> {
    const threshold = input.minimumAttendancePercentage ?? DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE;
    const attendancePercentageBySubject: Record<string, number> = {};
    let totalPendingCount = 0;

    if (input.lessonIdsBySubject) {
      for (const subjectId of input.subjectIds) {
        const lessonIds = input.lessonIdsBySubject[subjectId] ?? [];
        const records = await this.attendanceRepository.findByMemberAndLessonIds(
          input.studentId,
          lessonIds,
          transaction,
        );
        const statuses = records.map((r) => r.status);
        const breakdown = AttendancePolicy.calculatePercentage(statuses);
        totalPendingCount += breakdown.pendingCount;
        attendancePercentageBySubject[subjectId] = breakdown.attendancePercentage;
      }
    } else {
      const statuses = await this.attendanceRepository.findStatusesByFilter(
        { memberId: input.studentId },
        transaction,
      );
      const breakdown = AttendancePolicy.calculatePercentage(statuses);
      totalPendingCount = breakdown.pendingCount;
      for (const subjectId of input.subjectIds) {
        attendancePercentageBySubject[subjectId] = breakdown.attendancePercentage;
      }
    }

    const meetsMinimumAttendance = Object.values(attendancePercentageBySubject).every(
      (pct) => !AttendancePolicy.isBelowMinimum(pct, threshold),
    );

    return {
      hasPendingAttendances: totalPendingCount > 0,
      pendingAttendanceCount: totalPendingCount,
      meetsMinimumAttendance,
      attendancePercentageBySubject,
    };
  }

  public async initializeLessonAttendance(
    input: InitializeLessonAttendanceInput,
    transaction?: TransactionContext,
  ): Promise<InitializeLessonAttendanceOutput> {
    const run = async (tx: TransactionContext): Promise<InitializeLessonAttendanceOutput> => {
      const existingEvent = await this.attendanceRepository.findEventByIdempotencyKey(
        input.idempotencyKey,
        tx,
      );
      if (existingEvent) {
        if (existingEvent.eventType !== 'LESSON_ATTENDANCE_INITIALIZED') {
          throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
        }
        const existingRecords = await this.attendanceRepository.findByLessonId(input.lessonId, tx);
        if (existingRecords.length > 0 && existingRecords[0]!.lessonId !== input.lessonId) {
          throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
        }
        return {
          lessonId: input.lessonId,
          initializedCount: existingRecords.length,
        };
      }

      const uniqueStudentIds = Array.from(new Set(input.activeStudentIds));
      if (uniqueStudentIds.length === 0) {
        return {
          lessonId: input.lessonId,
          initializedCount: 0,
        };
      }

      const alreadyCreated = await this.attendanceRepository.findByLessonId(input.lessonId, tx);
      const alreadyCreatedMemberIds = new Set(alreadyCreated.map((a) => a.memberId));

      const now = new Date();
      const newAttendances = uniqueStudentIds
        .filter((memberId) => !alreadyCreatedMemberIds.has(memberId))
        .map((memberId) =>
          Attendance.create({
            lessonId: input.lessonId,
            memberId,
            now,
          }),
        );

      if (newAttendances.length > 0) {
        await this.attendanceRepository.saveMany(newAttendances, tx);
        await this.attendanceRepository.appendEvent(
          {
            attendanceId: newAttendances[0]!.attendanceId,
            eventType: 'LESSON_ATTENDANCE_INITIALIZED',
            previousStatus: null,
            newStatus: 'PENDING',
            reason: null,
            actorId: SYSTEM_ACTOR_ID,
            correlationId: input.correlationId,
            idempotencyKey: input.idempotencyKey,
            occurredAt: now,
          },
          tx,
        );
      }

      return {
        lessonId: input.lessonId,
        initializedCount: newAttendances.length,
      };
    };

    if (transaction) {
      return run(transaction);
    }
    return this.attendanceRepository.withTransaction(run);
  }

  public async cancelLessonAttendancePendencies(
    input: CancelLessonAttendancePendenciesInput,
    transaction?: TransactionContext,
  ): Promise<CancelLessonAttendancePendenciesOutput> {
    const run = async (tx: TransactionContext): Promise<CancelLessonAttendancePendenciesOutput> => {
      const existingEvent = await this.attendanceRepository.findEventByIdempotencyKey(
        input.idempotencyKey,
        tx,
      );
      if (existingEvent) {
        if (existingEvent.eventType !== 'LESSON_ATTENDANCE_PENDENCIES_CANCELED') {
          throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
        }
        return {
          lessonId: input.lessonId,
          canceledOrClearedCount: 0,
        };
      }

      const records = await this.attendanceRepository.findByLessonId(input.lessonId, tx);
      const hasRecordedAttendance = records.some((r) => r.status !== 'PENDING');
      if (hasRecordedAttendance) {
        throw AttendanceTrackingDomainError.lessonNotTaught(input.lessonId);
      }

      const deletedCount = await this.attendanceRepository.deletePendingByLessonId(
        input.lessonId,
        tx,
      );

      return {
        lessonId: input.lessonId,
        canceledOrClearedCount: deletedCount,
      };
    };

    if (transaction) {
      return run(transaction);
    }
    return this.attendanceRepository.withTransaction(run);
  }

  public async getAttendanceRecordsForReport(
    input: GetAttendanceRecordsForReportInput,
  ): Promise<GetAttendanceRecordsForReportOutput> {
    if (input.lessonIds.length > 250) {
      throw new Error('lessonIds must contain at most 250 items.');
    }
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 250) {
      throw new Error('limit must be an integer between 1 and 250.');
    }
    if (!Number.isInteger(input.offset) || input.offset < 0) {
      throw new Error('offset must be a non-negative integer.');
    }

    return this.attendanceRepository.findForReport({
      lessonIds: input.lessonIds,
      memberId: input.memberId ?? null,
      offset: input.offset,
      limit: input.limit,
    });
  }
}