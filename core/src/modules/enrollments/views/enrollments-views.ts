import type { PaginatedResponse } from '../../../shared/http/pagination';
import type { EnrollmentLockRequest } from '../models/domain/enrollment-lock-request';
import type { CreateEnrollmentOutput, EnrollmentLockRequestOutput, ListEnrollmentsOutput } from '../models/services';

function presentLockRequest(request: EnrollmentLockRequest) {
  return { ...request, requestedAt: request.requestedAt.toISOString(), decidedAt: request.decidedAt?.toISOString() ?? null };
}

export function toCreatedEnrollmentResponse(output: CreateEnrollmentOutput) {
  return {
    enrollmentId: output.enrollmentId, status: output.status, studentId: output.studentId, courseId: output.courseId,
    classroomGroupId: output.classroomGroupId, subjectIds: output.subjectIds, sortKey: output.sortKey, statusReason: output.statusReason,
    createdAt: output.createdAt.toISOString(), updatedAt: output.updatedAt.toISOString(),
  };
}

export function toEnrollmentLockRequestResponse(output: EnrollmentLockRequestOutput) {
  return { ...output, lockRequest: presentLockRequest(output.lockRequest) };
}

function presentListItem(item: ListEnrollmentsOutput['items'][number]) {
  const { lockRequest, student, ...enrollment } = item;
  return { ...toCreatedEnrollmentResponse(enrollment), student, lockRequest: lockRequest && presentLockRequest(lockRequest) };
}

export function toEnrollmentListResponse(output: ListEnrollmentsOutput): PaginatedResponse<ReturnType<typeof presentListItem>> {
  return { data: output.items.map(presentListItem), meta: { page: output.page, limit: output.limit, total: output.total } };
}
