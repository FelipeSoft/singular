import { randomUUID } from 'node:crypto';
import { AcademicCatalogDomainError } from './academic-catalog-domain-error.js';

export interface SubjectProps {
  subjectId: string;
  courseId: string;
  name: string;
  workloadHours: number;
  sortKey: number;
  prerequisiteSubjectIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSubjectInput {
  courseId: string;
  name: string;
  workloadHours: number;
  sortKey: number;
  prerequisiteSubjectIds?: string[];
}

export interface AddSubjectInput {
  name: string;
  workloadHours: number;
  sortKey: number;
  prerequisiteSubjectIds?: string[];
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

export class Subject {
  private readonly props: SubjectProps;

  private constructor(props: SubjectProps) {
    this.props = {
      subjectId: props.subjectId,
      courseId: props.courseId,
      name: props.name,
      workloadHours: props.workloadHours,
      sortKey: props.sortKey,
      prerequisiteSubjectIds: [...props.prerequisiteSubjectIds],
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }

  public static create(input: CreateSubjectInput): Subject {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid('Subject name must not be empty.');
    }
    if (!Number.isInteger(input.workloadHours) || input.workloadHours <= 0) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        'Subject workloadHours must be an integer greater than 0.',
      );
    }
    if (!Number.isInteger(input.sortKey) || input.sortKey < 1) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        'Subject sortKey must be an integer greater than or equal to 1.',
      );
    }

    const now = new Date();
    return new Subject({
      subjectId: generateUuidV7(),
      courseId: input.courseId,
      name: trimmedName,
      workloadHours: input.workloadHours,
      sortKey: input.sortKey,
      prerequisiteSubjectIds: Array.from(new Set(input.prerequisiteSubjectIds ?? [])),
      createdAt: now,
      updatedAt: now,
    });
  }

  public static with(props: SubjectProps): Subject {
    return new Subject(props);
  }

  public updateDetails(name: string, workloadHours: number, sortKey: number): void {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid('Subject name must not be empty.');
    }
    if (!Number.isInteger(workloadHours) || workloadHours <= 0) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        'Subject workloadHours must be an integer greater than 0.',
      );
    }
    if (!Number.isInteger(sortKey) || sortKey < 1) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        'Subject sortKey must be an integer greater than or equal to 1.',
      );
    }

    this.props.name = trimmedName;
    this.props.workloadHours = workloadHours;
    this.props.sortKey = sortKey;
    this.props.updatedAt = new Date();
  }

  public setPrerequisites(prerequisiteSubjectIds: string[]): void {
    this.props.prerequisiteSubjectIds = Array.from(new Set(prerequisiteSubjectIds));
    this.props.updatedAt = new Date();
  }

  public get subjectId(): string {
    return this.props.subjectId;
  }

  public get courseId(): string {
    return this.props.courseId;
  }

  public get name(): string {
    return this.props.name;
  }

  public get workloadHours(): number {
    return this.props.workloadHours;
  }

  public get sortKey(): number {
    return this.props.sortKey;
  }

  public get prerequisiteSubjectIds(): string[] {
    return [...this.props.prerequisiteSubjectIds];
  }

  public get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }

  public get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }

  public toSnapshot(): SubjectProps {
    return {
      subjectId: this.props.subjectId,
      courseId: this.props.courseId,
      name: this.props.name,
      workloadHours: this.props.workloadHours,
      sortKey: this.props.sortKey,
      prerequisiteSubjectIds: [...this.props.prerequisiteSubjectIds],
      createdAt: new Date(this.props.createdAt.getTime()),
      updatedAt: new Date(this.props.updatedAt.getTime()),
    };
  }
}