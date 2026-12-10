import { AbsenceJustificationProps } from '../models/domain/absence-justification.js';
import {
  AbsenceJustificationListItem,
  ListAbsenceJustificationsOutput,
} from '../models/services/list-absence-justifications.service.js';
import {
  GetStudentAttendanceSummaryOutput,
  StudentAttendanceSummaryItem,
} from '../models/services/get-student-attendance-summary.service.js';

export function presentCreatedAbsenceJustification(justification: AbsenceJustificationProps) {
  return {
    absenceJustificationId: justification.absenceJustificationId,
    attendanceId: justification.attendanceId,
    status: justification.status,
    fileId: justification.fileId,
    reason: justification.reason,
    response: justification.response,
    createdAt: justification.createdAt.toISOString(),
    updatedAt: justification.updatedAt.toISOString(),
  };
}

export function presentAttendanceItem(item: StudentAttendanceSummaryItem) {
  return {
    attendanceId: item.attendance.attendanceId,
    lessonId: item.attendance.lessonId,
    memberId: item.attendance.memberId,
    student: item.student
      ? {
          memberId: item.student.memberId,
          fullName: item.student.fullName,
          email: item.student.email,
          phone: item.student.phone,
        }
      : null,
    status: item.attendance.status,
    absenceJustificationId: item.absenceJustificationId,
    recordedAt: item.attendance.updatedAt.toISOString(),
  };
}

export function presentStudentAttendanceSummary(output: GetStudentAttendanceSummaryOutput) {
  return {
    data: output.items.map(presentAttendanceItem),
    summary: {
      totalLessons: output.summary.totalLessons,
      presentCount: output.summary.presentCount,
      absentCount: output.summary.absentCount,
      partialAbsenceCount: output.summary.partialAbsenceCount,
      excusedAbsenceCount: output.summary.excusedAbsenceCount,
      attendancePercentage: output.summary.attendancePercentage,
      lowAttendanceRisk: output.summary.lowAttendanceRisk,
    },
    meta: {
      page: output.page,
      limit: output.limit,
      total: output.total,
    },
  };
}

export function presentAbsenceJustificationItem(item: AbsenceJustificationListItem) {
  return {
    absenceJustificationId: item.absenceJustificationId,
    attendanceId: item.attendanceId,
    lessonId: item.lessonId,
    memberId: item.memberId,
    student: item.student
      ? {
          memberId: item.student.memberId,
          fullName: item.student.fullName,
          email: item.student.email,
          phone: item.student.phone,
        }
      : null,
    attendanceStatus: item.attendanceStatus,
    status: item.status,
    reason: item.reason,
    response: item.response,
    fileId: item.fileId,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

export function presentAbsenceJustificationsPage(output: ListAbsenceJustificationsOutput) {
  return {
    data: output.items.map(presentAbsenceJustificationItem),
    meta: {
      page: output.page,
      limit: output.limit,
      total: output.total,
    },
  };
}