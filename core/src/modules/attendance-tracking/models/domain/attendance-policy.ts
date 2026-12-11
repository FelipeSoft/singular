import { AttendanceStatus } from './attendance.js';
import { AttendanceTrackingDomainError } from './attendance-tracking-domain-error.js';

export const DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE = 75;
export const TEACHER_ATTENDANCE_DEADLINE_HOURS = 48;
export const STUDENT_JUSTIFICATION_DEADLINE_DAYS = 5;

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export interface AttendancePercentageBreakdown {
  totalRecords: number;
  presentCount: number;
  absentCount: number;
  partialAbsenceCount: number;
  excusedAbsenceCount: number;
  pendingCount: number;
  attendancePercentage: number;
}

export class AttendancePolicy {
  public static calculatePercentage(statuses: readonly AttendanceStatus[]): AttendancePercentageBreakdown {
    let presentCount = 0;
    let absentCount = 0;
    let partialAbsenceCount = 0;
    let excusedAbsenceCount = 0;
    let pendingCount = 0;

    for (const status of statuses) {
      switch (status) {
        case 'PRESENT':
          presentCount += 1;
          break;
        case 'ABSENT':
          absentCount += 1;
          break;
        case 'PARTIAL_ABSENCE':
          partialAbsenceCount += 1;
          break;
        case 'EXCUSED_ABSENCE':
          excusedAbsenceCount += 1;
          break;
        case 'PENDING':
          pendingCount += 1;
          break;
      }
    }

    const totalRecords = statuses.length;
    const evaluatedCount = totalRecords - pendingCount;

    if (evaluatedCount <= 0) {
      return {
        totalRecords,
        presentCount,
        absentCount,
        partialAbsenceCount,
        excusedAbsenceCount,
        pendingCount,
        attendancePercentage: 100,
      };
    }

    const weightedPresence = presentCount + excusedAbsenceCount + 0.5 * partialAbsenceCount;
    const rawPercentage = (weightedPresence / evaluatedCount) * 100;
    const attendancePercentage = Math.round((rawPercentage + Number.EPSILON) * 100) / 100;

    return {
      totalRecords,
      presentCount,
      absentCount,
      partialAbsenceCount,
      excusedAbsenceCount,
      pendingCount,
      attendancePercentage,
    };
  }

  public static isBelowMinimum(
    attendancePercentage: number,
    minimumPercentage?: number | null,
  ): boolean {
    const threshold = minimumPercentage ?? DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE;
    return attendancePercentage < threshold;
  }

  public static assertRecordingWithinDeadline(params: {
    lessonDate: Date;
    referenceDate: Date;
  }): void {
    const deadlineMs =
      params.lessonDate.getTime() + TEACHER_ATTENDANCE_DEADLINE_HOURS * MS_PER_HOUR;
    if (params.referenceDate.getTime() > deadlineMs) {
      throw AttendanceTrackingDomainError.deadlineExceeded('RECORD_ATTENDANCE');
    }
  }

  public static assertRectificationWithinDeadline(params: {
    actorRole: string;
    lessonDate: Date;
    referenceDate: Date;
    specialAuthorization?: boolean;
  }): void {
    if (params.actorRole === 'COORDINATOR' && (params.specialAuthorization ?? true)) {
      return;
    }

    const deadlineMs =
      params.lessonDate.getTime() + TEACHER_ATTENDANCE_DEADLINE_HOURS * MS_PER_HOUR;
    if (params.referenceDate.getTime() > deadlineMs) {
      throw AttendanceTrackingDomainError.deadlineExceeded('UPDATE_ATTENDANCE');
    }
  }

  public static assertJustificationSubmissionWithinDeadline(params: {
    actorRole: string;
    lessonDate: Date;
    referenceDate: Date;
  }): void {
    if (params.actorRole !== 'STUDENT') {
      return;
    }

    const deadlineMs =
      params.lessonDate.getTime() + STUDENT_JUSTIFICATION_DEADLINE_DAYS * MS_PER_DAY;
    if (params.referenceDate.getTime() > deadlineMs) {
      throw AttendanceTrackingDomainError.deadlineExceeded('REQUEST_ABSENCE_JUSTIFICATION');
    }
  }
}