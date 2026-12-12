import { v7 as uuidv7 } from 'uuid';
import type { CreateEnrollmentInput } from './create-enrollment-input';
import type { EnrollmentEvent, EnrollmentEventType } from './enrollment-event';
import type { EnrollmentLockRequest } from './enrollment-lock-request';
import type { EnrollmentLockRequestStatus } from './enrollment-lock-request-status';
import type { EnrollmentProps } from './enrollment-props';
import type { EnrollmentStatus } from './enrollment-status';
import { EnrollmentsDomainError } from './enrollments-domain-error';

function copyRequest(request: EnrollmentLockRequest | null): EnrollmentLockRequest | null {
  return request && { ...request, requestedAt: new Date(request.requestedAt), decidedAt: request.decidedAt && new Date(request.decidedAt) };
}

function textBetween(value: string, field: 'reason' | 'response'): string {
  const text = value.trim();
  if (text.length < 3 || text.length > 500) {
    const label = field === 'reason' ? 'Reason' : 'Response';
    throw EnrollmentsDomainError.validationError(field, `${label} must have between 3 and 500 characters`);
  }
  return text;
}

export class Enrollment {
  private readonly events: EnrollmentEvent[] = [];

  private constructor(private readonly props: EnrollmentProps) {}

  static create(input: CreateEnrollmentInput): Enrollment {
    Enrollment.validateSubjects(input.subjectIds);
    if (!Number.isInteger(input.sortKey) || input.sortKey < 1 || input.sortKey > 2_147_483_647) {
      throw EnrollmentsDomainError.validationError('sortKey', 'Sort key must be a positive integer');
    }
    const now = new Date();
    const enrollment = new Enrollment({
      studentId: input.studentId,
      courseId: input.courseId,
      classroomGroupId: input.classroomGroupId,
      subjectIds: [...input.subjectIds],
      sortKey: input.sortKey,
      enrollmentId: uuidv7(),
      status: 'PENDING',
      statusReason: null,
      lockRequest: null,
      createdAt: now,
      updatedAt: now,
    });
    enrollment.record('EnrollmentCreated', null, null, now);
    return enrollment;
  }

  static with(props: EnrollmentProps): Enrollment {
    return new Enrollment({
      ...props,
      subjectIds: [...props.subjectIds],
      lockRequest: copyRequest(props.lockRequest),
      createdAt: new Date(props.createdAt),
      updatedAt: new Date(props.updatedAt),
    });
  }

  static validateSubjects(subjectIds: readonly string[]): void {
    if (!subjectIds.length) {
      throw EnrollmentsDomainError.subjectsValidationFailed(['At least one subject is required.']);
    }
    if (new Set(subjectIds).size !== subjectIds.length) {
      throw EnrollmentsDomainError.subjectsValidationFailed(['Duplicate subject identifiers are not allowed.']);
    }
  }

  get enrollmentId() { return this.props.enrollmentId; }
  get status() { return this.props.status; }
  get studentId() { return this.props.studentId; }
  get courseId() { return this.props.courseId; }
  get classroomGroupId() { return this.props.classroomGroupId; }
  get subjectIds() { return [...this.props.subjectIds]; }
  get sortKey() { return this.props.sortKey; }
  get statusReason() { return this.props.statusReason; }
  get lockRequest() { return copyRequest(this.props.lockRequest); }
  get createdAt() { return new Date(this.props.createdAt); }
  get updatedAt() { return new Date(this.props.updatedAt); }
  get domainEvents(): readonly EnrollmentEvent[] { return this.events.map((event) => ({ ...event })); }

  toSnapshot(): EnrollmentProps {
    return { ...this.props, subjectIds: this.subjectIds, lockRequest: this.lockRequest,
      createdAt: this.createdAt, updatedAt: this.updatedAt };
  }

  addSubject(subjectId: string): void {
    this.changeSubjects([...this.subjectIds, subjectId], 'EnrollmentSubjectAdded');
  }

  removeSubject(subjectId: string): void {
    this.ensureStatus(['PENDING', 'ACTIVE'], 'remove a subject from');
    if (!this.props.subjectIds.includes(subjectId)) {
      throw EnrollmentsDomainError.subjectsValidationFailed(['The subject is not part of the enrollment.']);
    }
    this.changeSubjects(this.props.subjectIds.filter((id) => id !== subjectId), 'EnrollmentSubjectRemoved');
  }

  replaceSubjects(subjectIds: string[]): void {
    this.changeSubjects(subjectIds, 'EnrollmentSubjectsUpdated');
  }

  activate(): void {
    this.ensureStatus(['PENDING'], 'activate');
    this.transition('ACTIVE', 'EnrollmentActivated', null);
  }

  lock(reason?: string | null, decidedById: string | null = null): void {
    this.ensureStatus(['ACTIVE'], 'lock');
    const statusReason = reason?.trim() ?? null;
    if (statusReason === '') throw EnrollmentsDomainError.validationError('reason', 'Reason should not be empty');

    const previousStatus = this.status;
    this.props.status = 'LOCKED';
    this.props.statusReason = statusReason;
    const request = this.props.lockRequest;
    if (request?.status === 'PENDING') {
      this.decideRequest(request, 'APPROVED', decidedById, null, 'EnrollmentLockRequestApproved', request.reason, previousStatus);
    }
    this.record('EnrollmentLocked', previousStatus, statusReason);
  }

  reactivate(): void {
    this.ensureStatus(['LOCKED'], 'reactivate');
    this.transition('ACTIVE', 'EnrollmentActivated', null);
  }

  cancel(reason: string, decidedById: string | null = null): void {
    this.ensureStatus(['PENDING', 'ACTIVE', 'LOCKED'], 'cancel');
    if (!reason.trim()) throw EnrollmentsDomainError.validationError('reason', 'Reason must not be empty');
    this.transition('CANCELED', 'EnrollmentCanceled', reason.trim());
    this.cancelPendingRequest(decidedById);
  }

  complete(decidedById: string | null = null): void {
    this.ensureStatus(['ACTIVE'], 'complete');
    this.transition('COMPLETED', 'EnrollmentCompleted', null);
    this.cancelPendingRequest(decidedById);
  }

  fail(decidedById: string | null = null): void {
    this.ensureStatus(['ACTIVE'], 'fail');
    this.transition('FAILED', 'EnrollmentFailed', null);
    this.cancelPendingRequest(decidedById);
  }

  requestLock(reason: string, requestedAt: Date): void {
    this.ensureStatus(['ACTIVE'], 'request a lock for');
    if (this.props.lockRequest?.status === 'PENDING') {
      throw EnrollmentsDomainError.lockRequestAlreadyPending(this.enrollmentId);
    }
    const text = textBetween(reason, 'reason');
    this.props.lockRequest = {
      status: 'PENDING', reason: text, response: null, requestedAt: new Date(requestedAt), decidedAt: null, decidedById: null,
    };
    this.record('EnrollmentLockRequested', this.status, text);
  }

  cancelLockRequest(actorMemberId: string): void {
    const request = this.pendingRequest();
    this.decideRequest(request, 'CANCELED', actorMemberId, null, 'EnrollmentLockRequestCanceled', request.reason);
  }

  approveLockRequest(decidedById: string | null, response?: string | null): void {
    const request = this.pendingRequest();
    const text = response == null ? null : textBetween(response, 'response');
    const previousStatus = this.status;
    this.props.status = 'LOCKED';
    this.props.statusReason = request.reason;
    this.decideRequest(request, 'APPROVED', decidedById, text, 'EnrollmentLockRequestApproved', text ?? request.reason, previousStatus);
    this.record('EnrollmentLocked', previousStatus, request.reason);
  }

  rejectLockRequest(decidedById: string | null, response: string): void {
    const request = this.pendingRequest();
    const text = textBetween(response, 'response');
    this.decideRequest(request, 'REJECTED', decidedById, text, 'EnrollmentLockRequestRejected', text);
  }

  private changeSubjects(subjectIds: string[], event: EnrollmentEventType): void {
    this.ensureStatus(['PENDING', 'ACTIVE'], 'change subjects on');
    Enrollment.validateSubjects(subjectIds);
    this.props.subjectIds = [...subjectIds];
    this.record(event, this.status);
  }

  private ensureStatus(allowed: EnrollmentStatus[], action: string): void {
    if (!allowed.includes(this.status)) throw EnrollmentsDomainError.invalidStateTransition(this.status, action);
  }

  private pendingRequest(): EnrollmentLockRequest {
    if (this.props.lockRequest?.status !== 'PENDING') {
      throw EnrollmentsDomainError.lockRequestNotPending(this.enrollmentId, this.props.lockRequest?.status ?? null);
    }
    return this.props.lockRequest;
  }

  private cancelPendingRequest(decidedById: string | null): void {
    const request = this.props.lockRequest;
    if (request?.status === 'PENDING') {
      this.decideRequest(request, 'CANCELED', decidedById, null, 'EnrollmentLockRequestCanceled', request.reason);
    }
  }

  private decideRequest(
    request: EnrollmentLockRequest,
    status: Exclude<EnrollmentLockRequestStatus, 'PENDING'>,
    decidedById: string | null,
    response: string | null,
    event: EnrollmentEventType,
    reason: string,
    previousStatus: EnrollmentStatus = this.status,
  ): void {
    this.props.lockRequest = { ...request, status, response, decidedById, decidedAt: new Date() };
    this.record(event, previousStatus, reason);
  }

  private transition(status: EnrollmentStatus, event: EnrollmentEventType, reason: string | null): void {
    const previousStatus = this.status;
    this.props.status = status;
    this.props.statusReason = reason;
    this.record(event, previousStatus, reason);
  }

  private record(type: EnrollmentEventType, previousStatus: EnrollmentStatus | null, reason: string | null = null, now = new Date()): void {
    this.props.updatedAt = now;
    this.events.push({ type, previousStatus, newStatus: this.status, reason });
  }
}
