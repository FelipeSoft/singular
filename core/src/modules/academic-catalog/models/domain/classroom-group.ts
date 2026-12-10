import { randomUUID } from 'node:crypto';
import { AcademicCatalogDomainError } from './academic-catalog-domain-error.js';

export type ClassroomGroupStatus = 'OPEN' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELED';

export interface ClassroomSubjectOfferingProps {
  subjectId: string;
  teacherId: string;
  scheduleSlot: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClassroomGroupProps {
  classroomGroupId: string;
  courseId: string;
  academicTerm: string;
  sortKey: number;
  maxCapacity: number;
  enrolledCount: number;
  offerings: ClassroomSubjectOfferingProps[];
  status: ClassroomGroupStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateClassroomGroupInput {
  courseId: string;
  academicTerm: string;
  sortKey: number;
  maxCapacity: number;
}

const VALID_DAYS = new Set(['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB']);
const SCHEDULE_SLOT_REGEX = /^(SEG|TER|QUA|QUI|SEX|SAB)\s+([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

interface ParsedScheduleSlot {
  day: string;
  startMinutes: number;
  endMinutes: number;
}

export function parseScheduleSlot(scheduleSlot: string): ParsedScheduleSlot {
  const normalized = scheduleSlot.trim();
  if (!normalized || normalized.length > 100) {
    throw AcademicCatalogDomainError.courseOrClassroomInvalid(
      'Invalid scheduleSlot length or format.',
    );
  }

  const match = SCHEDULE_SLOT_REGEX.exec(normalized);
  if (!match) {
    throw AcademicCatalogDomainError.courseOrClassroomInvalid(
      `Invalid scheduleSlot format "${scheduleSlot}". Expected "<DAY> HH:MM-HH:MM".`,
    );
  }

  const day = match[1]!;
  if (!VALID_DAYS.has(day)) {
    throw AcademicCatalogDomainError.courseOrClassroomInvalid(`Invalid schedule day "${day}".`);
  }

  const startMinutes = Number(match[2]!) * 60 + Number(match[3]!);
  const endMinutes = Number(match[4]!) * 60 + Number(match[5]!);

  if (startMinutes >= endMinutes) {
    throw AcademicCatalogDomainError.courseOrClassroomInvalid(
      `Invalid scheduleSlot "${scheduleSlot}": start time must be earlier than end time.`,
    );
  }

  return { day, startMinutes, endMinutes };
}

export function doScheduleSlotsOverlap(slotA: string, slotB: string): boolean {
  const a = parseScheduleSlot(slotA);
  const b = parseScheduleSlot(slotB);
  if (a.day !== b.day) {
    return false;
  }
  return a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes;
}

function generateUuidV7(): string {
  const bytes = Buffer.from(randomUUID().replace(/-/g, ''), 'hex');
  const timestampMs = BigInt(Date.now());

  bytes[0] = Number((timestampMs >> 40n) & 0xffn);
  bytes[1] = Number((timestampMs >> 32n) & 0xffn);
  bytes[2] = Number((timestampMs >> 24n) & 0xffn);
  bytes[3] = Number((timestampMs >> 16n) & 0xffn);
  bytes[4] = Number((timestampMs >> 8n) & 0xffn);
  bytes[5] = Number(timestampMs & 0xffn);

  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class ClassroomSubjectOffering {
  private readonly props: ClassroomSubjectOfferingProps;

  private constructor(props: ClassroomSubjectOfferingProps) {
    this.props = {
      subjectId: props.subjectId,
      teacherId: props.teacherId,
      scheduleSlot: props.scheduleSlot,
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }

  public static with(props: ClassroomSubjectOfferingProps): ClassroomSubjectOffering {
    return new ClassroomSubjectOffering(props);
  }

  public get subjectId(): string {
    return this.props.subjectId;
  }

  public get teacherId(): string {
    return this.props.teacherId;
  }

  public get scheduleSlot(): string {
    return this.props.scheduleSlot;
  }

  public get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }

  public get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }

  public toSnapshot(): ClassroomSubjectOfferingProps {
    return {
      subjectId: this.props.subjectId,
      teacherId: this.props.teacherId,
      scheduleSlot: this.props.scheduleSlot,
      createdAt: new Date(this.props.createdAt.getTime()),
      updatedAt: new Date(this.props.updatedAt.getTime()),
    };
  }
}

export class ClassroomGroup {
  private readonly props: {
    classroomGroupId: string;
    courseId: string;
    academicTerm: string;
    sortKey: number;
    maxCapacity: number;
    enrolledCount: number;
    offerings: Map<string, ClassroomSubjectOfferingProps>;
    status: ClassroomGroupStatus;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  };

  private constructor(props: ClassroomGroupProps) {
    const offeringsMap = new Map<string, ClassroomSubjectOfferingProps>();
    for (const offering of props.offerings) {
      offeringsMap.set(offering.subjectId, {
        subjectId: offering.subjectId,
        teacherId: offering.teacherId,
        scheduleSlot: offering.scheduleSlot,
        createdAt: new Date(offering.createdAt.getTime()),
        updatedAt: new Date(offering.updatedAt.getTime()),
      });
    }

    this.props = {
      classroomGroupId: props.classroomGroupId,
      courseId: props.courseId,
      academicTerm: props.academicTerm,
      sortKey: props.sortKey,
      maxCapacity: props.maxCapacity,
      enrolledCount: props.enrolledCount,
      offerings: offeringsMap,
      status: props.status,
      version: props.version,
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }

  public static create(input: CreateClassroomGroupInput): ClassroomGroup {
    const academicTerm = input.academicTerm.trim();
    if (!academicTerm) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        'Classroom group academicTerm must not be empty.',
      );
    }
    if (!Number.isInteger(input.sortKey) || input.sortKey < 1) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        'Classroom group sortKey must be an integer greater than or equal to 1.',
      );
    }
    if (!Number.isInteger(input.maxCapacity) || input.maxCapacity <= 0) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        'Classroom group maxCapacity must be an integer greater than 0.',
      );
    }

    const now = new Date();
    return new ClassroomGroup({
      classroomGroupId: generateUuidV7(),
      courseId: input.courseId,
      academicTerm,
      sortKey: input.sortKey,
      maxCapacity: input.maxCapacity,
      enrolledCount: 0,
      offerings: [],
      status: 'OPEN',
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
  }

  public static with(props: ClassroomGroupProps): ClassroomGroup {
    return new ClassroomGroup(props);
  }

  public offerSubject(subjectId: string, teacherId: string, scheduleSlot: string): void {
    if (this.props.status !== 'OPEN' && this.props.status !== 'IN_PROGRESS') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Cannot offer subject in classroom group with status "${this.props.status}".`,
      );
    }
    if (this.props.offerings.has(subjectId)) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Subject "${subjectId}" is already offered in classroom group "${this.props.classroomGroupId}".`,
      );
    }

    const normalizedSlot = scheduleSlot.trim();
    parseScheduleSlot(normalizedSlot);

    for (const existing of this.props.offerings.values()) {
      if (existing.scheduleSlot === normalizedSlot) {
        throw AcademicCatalogDomainError.scheduleSlotConflict(
          this.props.classroomGroupId,
          normalizedSlot,
        );
      }
    }

    const now = new Date();
    this.props.offerings.set(subjectId, {
      subjectId,
      teacherId,
      scheduleSlot: normalizedSlot,
      createdAt: now,
      updatedAt: now,
    });
    this.props.updatedAt = now;
  }

  public assignTeacher(subjectId: string, teacherId: string): void {
    if (this.props.status !== 'OPEN' && this.props.status !== 'IN_PROGRESS') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Cannot assign teacher in classroom group with status "${this.props.status}".`,
      );
    }

    const offering = this.props.offerings.get(subjectId);
    if (!offering) {
      throw AcademicCatalogDomainError.subjectNotFound(this.props.courseId, subjectId);
    }

    const now = new Date();
    offering.teacherId = teacherId;
    offering.updatedAt = now;
    this.props.updatedAt = now;
  }

  public reserveSeat(): void {
    if (this.props.status !== 'OPEN' && this.props.status !== 'IN_PROGRESS') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Cannot reserve seat in classroom group with status "${this.props.status}".`,
      );
    }
    if (this.props.enrolledCount >= this.props.maxCapacity) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Classroom group "${this.props.classroomGroupId}" has no available seats.`,
      );
    }

    this.props.enrolledCount += 1;
    this.props.version += 1;
    this.props.updatedAt = new Date();
  }

  public releaseSeat(): void {
    if (this.props.status === 'CLOSED' || this.props.status === 'CANCELED') {
      throw AcademicCatalogDomainError.invalidClassroomTransition(
        this.props.status,
        this.props.status,
      );
    }
    if (this.props.enrolledCount <= 0) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Classroom group "${this.props.classroomGroupId}" has no enrolled seats to release.`,
      );
    }

    this.props.enrolledCount -= 1;
    this.props.version += 1;
    this.props.updatedAt = new Date();
  }

  public startClasses(): void {
    if (this.props.status === 'CLOSED' || this.props.status === 'CANCELED' || this.props.status === 'IN_PROGRESS') {
      throw AcademicCatalogDomainError.invalidClassroomTransition(this.props.status, 'IN_PROGRESS');
    }

    const hasTeacherAssigned = Array.from(this.props.offerings.values()).some(
      (offering) => Boolean(offering.teacherId),
    );
    if (!hasTeacherAssigned) {
      throw AcademicCatalogDomainError.classroomTransitionBlocked(
        'Cannot start classes without at least one subject offering assigned to a teacher.',
      );
    }

    this.props.status = 'IN_PROGRESS';
    this.props.updatedAt = new Date();
  }

  public close(): void {
    if (this.props.status !== 'IN_PROGRESS') {
      throw AcademicCatalogDomainError.invalidClassroomTransition(this.props.status, 'CLOSED');
    }

    this.props.status = 'CLOSED';
    this.props.updatedAt = new Date();
  }

  public cancel(): void {
    if (this.props.status !== 'OPEN') {
      throw AcademicCatalogDomainError.invalidClassroomTransition(this.props.status, 'CANCELED');
    }

    this.props.status = 'CANCELED';
    this.props.updatedAt = new Date();
  }

  public get classroomGroupId(): string {
    return this.props.classroomGroupId;
  }

  public get courseId(): string {
    return this.props.courseId;
  }

  public get academicTerm(): string {
    return this.props.academicTerm;
  }

  public get sortKey(): number {
    return this.props.sortKey;
  }

  public get maxCapacity(): number {
    return this.props.maxCapacity;
  }

  public get enrolledCount(): number {
    return this.props.enrolledCount;
  }

  public get availableSeats(): number {
    return this.props.maxCapacity - this.props.enrolledCount;
  }

  public get offerings(): ClassroomSubjectOffering[] {
    return Array.from(this.props.offerings.values()).map((offering) =>
      ClassroomSubjectOffering.with(offering),
    );
  }

  public get status(): ClassroomGroupStatus {
    return this.props.status;
  }

  public get version(): number {
    return this.props.version;
  }

  public get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }

  public get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }

  public toSnapshot(): ClassroomGroupProps {
    return {
      classroomGroupId: this.props.classroomGroupId,
      courseId: this.props.courseId,
      academicTerm: this.props.academicTerm,
      sortKey: this.props.sortKey,
      maxCapacity: this.props.maxCapacity,
      enrolledCount: this.props.enrolledCount,
      offerings: Array.from(this.props.offerings.values()).map((offering) => ({
        subjectId: offering.subjectId,
        teacherId: offering.teacherId,
        scheduleSlot: offering.scheduleSlot,
        createdAt: new Date(offering.createdAt.getTime()),
        updatedAt: new Date(offering.updatedAt.getTime()),
      })),
      status: this.props.status,
      version: this.props.version,
      createdAt: new Date(this.props.createdAt.getTime()),
      updatedAt: new Date(this.props.updatedAt.getTime()),
    };
  }
}