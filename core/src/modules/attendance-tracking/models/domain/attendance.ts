import { v7 } from 'uuid';
import {
  AbsenceJustification,
  CreateAbsenceJustificationInput,
} from './absence-justification.js';
import { AttendanceTrackingDomainError } from './attendance-tracking-domain-error.js';

export type AttendanceStatus =
  | 'PENDING'
  | 'PRESENT'
  | 'ABSENT'
  | 'PARTIAL_ABSENCE'
  | 'EXCUSED_ABSENCE';

export interface AttendanceProps {
  attendanceId: string;
  status: AttendanceStatus;
  lessonId: string;
  memberId: string;
  idempotencyKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAttendanceInput {
  lessonId: string;
  memberId: string;
  idempotencyKey?: string | null;
  now?: Date;
}

export type JustifyAttendanceInput = Omit<CreateAbsenceJustificationInput, 'attendanceId'>;

export class Attendance {
  private readonly props: AttendanceProps;

  private constructor(props: AttendanceProps) {
    this.props = props;
  }

  public static create(input: CreateAttendanceInput): Attendance {
    const now = input.now ?? new Date();
    return new Attendance({
      attendanceId: v7().toString(),
      status: 'PENDING',
      lessonId: input.lessonId,
      memberId: input.memberId,
      idempotencyKey: input.idempotencyKey ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  public static with(props: AttendanceProps): Attendance {
    return new Attendance({
      ...props,
      createdAt: new Date(props.createdAt),
      updatedAt: new Date(props.updatedAt),
    });
  }

  public markAsPresent(now: Date = new Date()): void {
    this.transitionTo('PRESENT', now);
  }

  public markAsAbsent(now: Date = new Date()): void {
    this.transitionTo('ABSENT', now);
  }

  public markAsPartialAbsence(now: Date = new Date()): void {
    this.transitionTo('PARTIAL_ABSENCE', now);
  }

  public justifyAbsent(input: JustifyAttendanceInput): AbsenceJustification {
    if (this.props.status !== 'ABSENT' && this.props.status !== 'PARTIAL_ABSENCE') {
      throw AttendanceTrackingDomainError.invalidAttendanceTransition(
        this.props.status,
        'EXCUSED_ABSENCE',
      );
    }

    return AbsenceJustification.create({
      attendanceId: this.props.attendanceId,
      fileId: input.fileId,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey ?? null,
      ...(input.now === undefined ? {} : { now: input.now }),
    });
  }

  public markAsExcusedAbsence(now: Date = new Date()): void {
    if (this.props.status !== 'ABSENT' && this.props.status !== 'PARTIAL_ABSENCE') {
      throw AttendanceTrackingDomainError.invalidAttendanceTransition(
        this.props.status,
        'EXCUSED_ABSENCE',
      );
    }

    this.props.status = 'EXCUSED_ABSENCE';
    this.props.updatedAt = now;
  }

  private transitionTo(
    targetStatus: 'PRESENT' | 'ABSENT' | 'PARTIAL_ABSENCE',
    now: Date,
  ): void {
    if (this.props.status === 'EXCUSED_ABSENCE') {
      throw AttendanceTrackingDomainError.invalidAttendanceTransition(
        this.props.status,
        targetStatus,
      );
    }

    if (this.props.status === targetStatus) {
      throw AttendanceTrackingDomainError.invalidAttendanceTransition(
        this.props.status,
        targetStatus,
      );
    }

    this.props.status = targetStatus;
    this.props.updatedAt = now;
  }

  public get attendanceId(): string {
    return this.props.attendanceId;
  }

  public get status(): AttendanceStatus {
    return this.props.status;
  }

  public get lessonId(): string {
    return this.props.lessonId;
  }

  public get memberId(): string {
    return this.props.memberId;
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

  public toSnapshot(): AttendanceProps {
    return {
      ...this.props,
      createdAt: new Date(this.props.createdAt),
      updatedAt: new Date(this.props.updatedAt),
    };
  }
}