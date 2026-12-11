import { v7 as uuidv7 } from 'uuid';
import { AcademicCatalogDomainError } from './academic-catalog-domain-error.js';
import { Subject, type AddSubjectInput, type SubjectProps } from './subject.js';

export type CourseStatus = 'ACTIVE' | 'INACTIVE';

export interface CourseProps {
  courseId: string;
  name: string;
  description: string | null;
  minSubjectsPerTerm?: number | null;
  minCreditsPerTerm?: number | null;
  subjects: SubjectProps[];
  status: CourseStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCourseInput {
  name: string;
  description: string | null;
}

export class Course {
  private readonly props: {
    courseId: string;
    name: string;
    description: string | null;
    minSubjectsPerTerm: number | null;
    minCreditsPerTerm: number | null;
    subjects: Map<string, Subject>;
    status: CourseStatus;
    createdAt: Date;
    updatedAt: Date;
  };

  private constructor(props: CourseProps) {
    const subjectsMap = new Map<string, Subject>();
    for (const subjectSnap of props.subjects) {
      const subject = Subject.with(subjectSnap);
      subjectsMap.set(subject.subjectId, subject);
    }

    this.props = {
      courseId: props.courseId,
      name: props.name,
      description: props.description,
      minSubjectsPerTerm: props.minSubjectsPerTerm ?? null,
      minCreditsPerTerm: props.minCreditsPerTerm ?? null,
      subjects: subjectsMap,
      status: props.status,
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }

  public static create(input: CreateCourseInput): Course {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid('Course name must not be empty.');
    }

    const now = new Date();
    return new Course({
      courseId: uuidv7(),
      name: trimmedName,
      description: input.description ?? null,
      minSubjectsPerTerm: null,
      minCreditsPerTerm: null,
      subjects: [],
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
  }

  public static with(props: CourseProps): Course {
    return new Course(props);
  }

  public addSubject(input: AddSubjectInput): Subject {
    this.ensureActive('Cannot add subjects to an INACTIVE course.');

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

    const normalizedName = trimmedName.toLowerCase();
    for (const existing of this.props.subjects.values()) {
      if (existing.name.trim().toLowerCase() === normalizedName) {
        throw AcademicCatalogDomainError.duplicateSubjectName(this.props.courseId, trimmedName);
      }
    }

    const prereqIds = Array.from(new Set(input.prerequisiteSubjectIds ?? []));
    this.validatePrerequisitesForSubject(
      null,
      input.sortKey,
      prereqIds,
      new Map<string, string[]>(),
    );

    const subject = Subject.create({
      courseId: this.props.courseId,
      name: trimmedName,
      workloadHours: input.workloadHours,
      credits: input.credits ?? null,
      sortKey: input.sortKey,
      prerequisiteSubjectIds: prereqIds,
    });

    this.props.subjects.set(subject.subjectId, subject);
    this.props.updatedAt = new Date();
    return Subject.with(subject.toSnapshot());
  }

  public removeSubject(subjectId: string): void {
    this.ensureActive('Cannot remove subjects from an INACTIVE course.');

    const target = this.props.subjects.get(subjectId);
    if (!target) {
      throw AcademicCatalogDomainError.subjectNotFound(this.props.courseId, subjectId);
    }

    const dependentNames: string[] = [];
    for (const candidate of this.props.subjects.values()) {
      if (candidate.subjectId === subjectId) {
        continue;
      }
      if (candidate.prerequisiteSubjectIds.includes(subjectId)) {
        dependentNames.push(candidate.name);
      }
    }

    if (dependentNames.length > 0) {
      throw AcademicCatalogDomainError.subjectInUse(subjectId, [
        `Referenced as prerequisite by: ${dependentNames.join(', ')}`,
      ]);
    }

    this.props.subjects.delete(subjectId);
    this.props.updatedAt = new Date();
  }

  public updateSubjectPrerequisites(subjectId: string, prerequisiteSubjectIds: string[]): void {
    this.ensureActive('Cannot update prerequisites in an INACTIVE course.');

    const target = this.props.subjects.get(subjectId);
    if (!target) {
      throw AcademicCatalogDomainError.subjectNotFound(this.props.courseId, subjectId);
    }

    const normalizedPrereqs = Array.from(new Set(prerequisiteSubjectIds));
    const overrideMap = new Map<string, string[]>([[subjectId, normalizedPrereqs]]);
    this.validatePrerequisitesForSubject(subjectId, target.sortKey, normalizedPrereqs, overrideMap);

    target.setPrerequisites(normalizedPrereqs);
    this.props.updatedAt = new Date();
  }

  public updateDetails(name: string, description: string | null): void {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid('Course name must not be empty.');
    }

    this.props.name = trimmedName;
    this.props.description = description ?? null;
    this.props.updatedAt = new Date();
  }

  public activate(): void {
    if (this.props.status === 'ACTIVE') {
      return;
    }
    this.props.status = 'ACTIVE';
    this.props.updatedAt = new Date();
  }

  public inactivate(): void {
    if (this.props.status !== 'ACTIVE') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Only ACTIVE courses can be inactivated (current status: ${this.props.status}).`,
      );
    }
    this.props.status = 'INACTIVE';
    this.props.updatedAt = new Date();
  }

  public get courseId(): string {
    return this.props.courseId;
  }

  public get name(): string {
    return this.props.name;
  }

  public get description(): string | null {
    return this.props.description;
  }

  public get minSubjectsPerTerm(): number | null {
    return this.props.minSubjectsPerTerm;
  }

  public get minCreditsPerTerm(): number | null {
    return this.props.minCreditsPerTerm;
  }

  public get totalWorkloadHours(): number {
    let total = 0;
    for (const subject of this.props.subjects.values()) {
      total += subject.workloadHours;
    }
    return total;
  }

  public get subjects(): Subject[] {
    return Array.from(this.props.subjects.values()).map((subject) =>
      Subject.with(subject.toSnapshot()),
    );
  }

  public get status(): CourseStatus {
    return this.props.status;
  }

  public get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }

  public get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }

  public toSnapshot(): CourseProps {
    return {
      courseId: this.props.courseId,
      name: this.props.name,
      description: this.props.description,
      minSubjectsPerTerm: this.props.minSubjectsPerTerm,
      minCreditsPerTerm: this.props.minCreditsPerTerm,
      subjects: Array.from(this.props.subjects.values()).map((subject) => subject.toSnapshot()),
      status: this.props.status,
      createdAt: new Date(this.props.createdAt.getTime()),
      updatedAt: new Date(this.props.updatedAt.getTime()),
    };
  }

  private ensureActive(reason: string): void {
    if (this.props.status !== 'ACTIVE') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(reason);
    }
  }

  private validatePrerequisitesForSubject(
    targetSubjectId: string | null,
    targetSortKey: number,
    prerequisiteSubjectIds: string[],
    overrideMap: Map<string, string[]>,
  ): void {
    const reasons: string[] = [];

    if (targetSubjectId && prerequisiteSubjectIds.includes(targetSubjectId)) {
      reasons.push(`Subject "${targetSubjectId}" cannot be a prerequisite of itself.`);
    }

    for (const prereqId of prerequisiteSubjectIds) {
      const prereq = this.props.subjects.get(prereqId);
      if (!prereq) {
        reasons.push(`Prerequisite subject "${prereqId}" does not belong to course "${this.props.courseId}".`);
        continue;
      }
      if (prereq.sortKey > targetSortKey) {
        reasons.push(
          `Prerequisite subject "${prereq.subjectId}" (sortKey ${prereq.sortKey}) cannot be after dependent subject (sortKey ${targetSortKey}).`,
        );
      }
    }

    if (targetSubjectId) {
      const adjacency = new Map<string, string[]>();
      for (const subj of this.props.subjects.values()) {
        const edges = overrideMap.get(subj.subjectId) ?? subj.prerequisiteSubjectIds;
        adjacency.set(subj.subjectId, edges);
      }

      const visited = new Set<string>();
      const visiting = new Set<string>();

      const hasCycle = (nodeId: string): boolean => {
        if (visiting.has(nodeId)) {
          return true;
        }
        if (visited.has(nodeId)) {
          return false;
        }
        visiting.add(nodeId);
        for (const nextId of adjacency.get(nodeId) ?? []) {
          if (hasCycle(nextId)) {
            return true;
          }
        }
        visiting.delete(nodeId);
        visited.add(nodeId);
        return false;
      };

      if (hasCycle(targetSubjectId)) {
        reasons.push('Prerequisite graph contains a dependency cycle.');
      }
    }

    if (reasons.length > 0) {
      if (reasons.includes('Prerequisite graph contains a dependency cycle.')) {
        throw AcademicCatalogDomainError.circularPrerequisite(reasons);
      }
      throw AcademicCatalogDomainError.invalidPrerequisites(reasons);
    }
  }
}