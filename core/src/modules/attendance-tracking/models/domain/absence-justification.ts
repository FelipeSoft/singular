import { v7 } from 'uuid';
import { AttendanceTrackingDomainError } from './attendance-tracking-domain-error.js';

export type AbsenceJustificationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface AbsenceJustificationProps {
  absenceJustificationId: string;
  attendanceId: string;
  status: AbsenceJustificationStatus;
  fileId: string | null;
  reason: string;
  response: string | null;
  idempotencyKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAbsenceJustificationInput {
  attendanceId: string;
  fileId: string | null;
  reason: string;
  idempotencyKey?: string | null;
  now?: Date;
}

export class AbsenceJustification {
  private readonly props: AbsenceJustificationProps;

  private constructor(props: AbsenceJustificationProps) {
    this.props = props;
  }

  public static create(input: CreateAbsenceJustificationInput): AbsenceJustification {
    const trimmedReason = input.reason.trim();
    if (!trimmedReason) {
      throw new Error('Justification reason must not be empty.');
    }

    const now = input.now ?? new Date();
    return new AbsenceJustification({
      absenceJustificationId: v7().toString(),
      attendanceId: input.attendanceId,
      status: 'PENDING',
      fileId: input.fileId ?? null,
      reason: trimmedReason,
      response: null,
      idempotencyKey: input.idempotencyKey ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  public static with(props: AbsenceJustificationProps): AbsenceJustification {
    return new AbsenceJustification({
      ...props,
      createdAt: new Date(props.createdAt),
      updatedAt: new Date(props.updatedAt),
    });
  }

  public approve(response?: string | null, now: Date = new Date()): void {
    if (this.props.status !== 'PENDING') {
      throw AttendanceTrackingDomainError.justificationAlreadyDecided(
        this.props.absenceJustificationId,
        this.props.status,
      );
    }

    const normalizedResponse =
      response === undefined || response === null ? null : response.trim() || null;

    this.props.status = 'APPROVED';
    this.props.response = normalizedResponse;
    this.props.updatedAt = now;
  }

  public reject(response: string, now: Date = new Date()): void {
    if (this.props.status !== 'PENDING') {
      throw AttendanceTrackingDomainError.justificationAlreadyDecided(
        this.props.absenceJustificationId,
        this.props.status,
      );
    }

    const trimmedResponse = response.trim();
    if (!trimmedResponse) {
      throw new Error('Response is required when rejecting an absence justification.');
    }

    this.props.status = 'REJECTED';
    this.props.response = trimmedResponse;
    this.props.updatedAt = now;
  }

  public get absenceJustificationId(): string {
    return this.props.absenceJustificationId;
  }

  public get attendanceId(): string {
    return this.props.attendanceId;
  }

  public get status(): AbsenceJustificationStatus {
    return this.props.status;
  }

  public get fileId(): string | null {
    return this.props.fileId;
  }

  public get reason(): string {
    return this.props.reason;
  }

  public get response(): string | null {
    return this.props.response;
  }

  public get idempotencyKey(): string | null | undefined {
    return this.props.idempotencyKey;
  }

  public get createdAt(): Date {
    return new Date(this.props.createdAt);
  }

  public get updatedAt(): Date {
    return new Date(this.props.updatedAt);
  }

  public toSnapshot(): AbsenceJustificationProps {
    return {
      ...this.props,
      createdAt: new Date(this.props.createdAt),
      updatedAt: new Date(this.props.updatedAt),
    };
  }
}