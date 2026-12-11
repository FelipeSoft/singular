import { LessonsDomainError } from './lessons-domain-error';

export type LessonStatus = 'SCHEDULED' | 'TAUGHT' | 'CANCELED';

export interface LessonProps {
  lessonId: string;
  classroomGroupId: string;
  subjectId: string;
  memberId: string;
  status?: LessonStatus;
  content: string;
  scheduledFor: string;
  startTime: string;
  endTime: string;
  lessonDurationMinutes: number;
  room: string | null;
  fileIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateLessonInput {
  lessonId?: string;
  classroomGroupId: string;
  subjectId: string;
  memberId: string;
  content: string;
  scheduledFor: string;
  startTime: string;
  endTime: string;
  lessonDurationMinutes: number;
  room?: string | null;
  fileIds?: string[];
  createdAt?: Date;
  updatedAt?: Date;
}

function generateUuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  const now = BigInt(Date.now());
  bytes[0] = Number((now >> 40n) & 0xffn);
  bytes[1] = Number((now >> 32n) & 0xffn);
  bytes[2] = Number((now >> 24n) & 0xffn);
  bytes[3] = Number((now >> 16n) & 0xffn);
  bytes[4] = Number((now >> 8n) & 0xffn);
  bytes[5] = Number(now & 0xffn);

  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseTimeToMinutes(value: string): number {
  const parts = value.split(':').map(Number);
  const hours = parts[0] ?? 0;
  const minutes = parts[1] ?? 0;
  return hours * 60 + minutes;
}

function validateScheduleWindow(
  startTime: string,
  endTime: string,
  lessonDurationMinutes: number,
): void {
  const startMinutes = parseTimeToMinutes(startTime);
  const endMinutes = parseTimeToMinutes(endTime);
  const diff = endMinutes - startMinutes;

  if (diff <= 0) {
    throw LessonsDomainError.invalidTimeRange(startTime, endTime);
  }
  if (!Number.isInteger(lessonDurationMinutes) || lessonDurationMinutes <= 0 || diff !== lessonDurationMinutes) {
    throw LessonsDomainError.invalidTimeRange(startTime, endTime);
  }
}

function normalizeRoom(room: string | null | undefined): string | null {
  if (room === undefined || room === null) {
    return null;
  }
  const trimmed = room.trim();
  if (trimmed.length > 60) {
    throw LessonsDomainError.invalidStateTransition('SCHEDULED', 'INVALID_ROOM');
  }
  return trimmed.length > 0 ? trimmed : null;
}

export class Lesson {
  private _status: LessonStatus;
  private _content: string;
  private _scheduledFor: string;
  private _startTime: string;
  private _endTime: string;
  private _lessonDurationMinutes: number;
  private _room: string | null;
  private _fileIds: string[];
  private _updatedAt: Date;

  private constructor(
    public readonly lessonId: string,
    public readonly classroomGroupId: string,
    public readonly subjectId: string,
    public readonly memberId: string,
    status: LessonStatus,
    content: string,
    scheduledFor: string,
    startTime: string,
    endTime: string,
    lessonDurationMinutes: number,
    room: string | null,
    fileIds: string[],
    public readonly createdAt: Date,
    updatedAt: Date,
  ) {
    this._status = status;
    this._content = content;
    this._scheduledFor = scheduledFor;
    this._startTime = startTime;
    this._endTime = endTime;
    this._lessonDurationMinutes = lessonDurationMinutes;
    this._room = room;
    this._fileIds = [...fileIds];
    this._updatedAt = updatedAt;
  }

  static create(input: CreateLessonInput): Lesson {
    validateScheduleWindow(input.startTime, input.endTime, input.lessonDurationMinutes);
    const now = input.createdAt ?? new Date();
    const room = normalizeRoom(input.room);

    return new Lesson(
      input.lessonId ?? generateUuidV7(),
      input.classroomGroupId,
      input.subjectId,
      input.memberId,
      'SCHEDULED',
      input.content,
      input.scheduledFor,
      input.startTime,
      input.endTime,
      input.lessonDurationMinutes,
      room,
      input.fileIds ?? [],
      now,
      input.updatedAt ?? now,
    );
  }

  static with(props: LessonProps): Lesson {
    return new Lesson(
      props.lessonId,
      props.classroomGroupId,
      props.subjectId,
      props.memberId,
      props.status ?? 'SCHEDULED',
      props.content,
      props.scheduledFor,
      props.startTime,
      props.endTime,
      props.lessonDurationMinutes,
      props.room,
      props.fileIds,
      props.createdAt,
      props.updatedAt,
    );
  }

  get status(): LessonStatus {
    return this._status;
  }

  get content(): string {
    return this._content;
  }

  get scheduledFor(): string {
    return this._scheduledFor;
  }

  get startTime(): string {
    return this._startTime;
  }

  get endTime(): string {
    return this._endTime;
  }

  get lessonDurationMinutes(): number {
    return this._lessonDurationMinutes;
  }

  get room(): string | null {
    return this._room;
  }

  get fileIds(): string[] {
    return [...this._fileIds];
  }

  get updatedAt(): Date {
    return this._updatedAt;
  }

  updateDetails(params: {
    content?: string;
    scheduledFor?: string;
    startTime?: string;
    endTime?: string;
    lessonDurationMinutes?: number;
    room?: string | null;
  }): void {
    if (this._status !== 'SCHEDULED') {
      throw LessonsDomainError.invalidStateTransition(this._status, 'UPDATE');
    }

    const nextStart = params.startTime ?? this._startTime;
    const nextEnd = params.endTime ?? this._endTime;
    const nextDuration = params.lessonDurationMinutes ?? this._lessonDurationMinutes;
    validateScheduleWindow(nextStart, nextEnd, nextDuration);

    if (params.content !== undefined) {
      if (params.content.trim().length === 0) {
        throw LessonsDomainError.invalidStateTransition(this._status, 'EMPTY_CONTENT');
      }
      this._content = params.content;
    }
    if (params.scheduledFor !== undefined) {
      this._scheduledFor = params.scheduledFor;
    }
    this._startTime = nextStart;
    this._endTime = nextEnd;
    this._lessonDurationMinutes = nextDuration;
    if (params.room !== undefined) {
      this._room = normalizeRoom(params.room);
    }
    this._updatedAt = new Date();
  }

  addFile(fileId: string): void {
    if (this._status === 'CANCELED') {
      throw LessonsDomainError.invalidStateTransition(this._status, 'ATTACH_MATERIAL');
    }
    if (this._fileIds.includes(fileId)) {
      throw LessonsDomainError.invalidStateTransition(this._status, 'ATTACH_MATERIAL_DUPLICATE');
    }
    this._fileIds.push(fileId);
    this._updatedAt = new Date();
  }

  removeFile(fileId: string): void {
    if (this._status === 'CANCELED') {
      throw LessonsDomainError.invalidStateTransition(this._status, 'REMOVE_MATERIAL');
    }
    const index = this._fileIds.indexOf(fileId);
    if (index === -1) {
      throw LessonsDomainError.materialNotFound(this.lessonId, fileId);
    }
    this._fileIds.splice(index, 1);
    this._updatedAt = new Date();
  }

  teach(content: string, referenceDate?: string): void {
    if (this._status !== 'SCHEDULED') {
      throw LessonsDomainError.invalidStateTransition(this._status, 'TEACH');
    }
    if (content.trim().length === 0) {
      throw LessonsDomainError.invalidStateTransition(this._status, 'EMPTY_CONTENT');
    }
    if (referenceDate !== undefined && this._scheduledFor > referenceDate) {
      throw LessonsDomainError.futureLessonCannotBeTaught(this.lessonId, this._scheduledFor);
    }

    this._content = content;
    this._status = 'TAUGHT';
    this._updatedAt = new Date();
  }

  cancel(reason: string): void {
    if (this._status !== 'SCHEDULED') {
      throw LessonsDomainError.invalidStateTransition(this._status, 'CANCEL');
    }
    if (reason.trim().length === 0) {
      throw LessonsDomainError.invalidStateTransition(this._status, 'EMPTY_REASON');
    }

    this._status = 'CANCELED';
    this._updatedAt = new Date();
  }

  toSnapshot(): LessonProps {
    return {
      lessonId: this.lessonId,
      classroomGroupId: this.classroomGroupId,
      subjectId: this.subjectId,
      memberId: this.memberId,
      status: this._status,
      content: this._content,
      scheduledFor: this._scheduledFor,
      startTime: this._startTime,
      endTime: this._endTime,
      lessonDurationMinutes: this._lessonDurationMinutes,
      room: this._room,
      fileIds: [...this._fileIds],
      createdAt: this.createdAt,
      updatedAt: this._updatedAt,
    };
  }
}