import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentsClassroomContract } from '../../../enrollments/facades/classroom-enrollment-contract';
import type { LessonsSubjectClassroomContract } from '../../../lessons/facades/subject-classroom-lessons-contract';
import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomGroupRepository } from '../repositories/classroom-group-repository';
import {
  AcademicCatalogAuditEventType,
  type CourseRepository,
} from '../repositories/course-repository';
import type { CourseMatrixOutput } from './add-course-subject.service';

export interface RemoveCourseSubjectServiceInput {
  idempotencyKey: string;
  courseId: string;
  subjectId: string;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface RemoveCourseSubjectUseCase {
  execute(input: RemoveCourseSubjectServiceInput): Promise<CourseMatrixOutput>;
}

export type { CourseMatrixOutput } from './add-course-subject.service';

export class RemoveCourseSubjectService implements RemoveCourseSubjectUseCase {
  constructor(
    private readonly courseRepository: CourseRepository,
    private readonly classroomGroupRepository: ClassroomGroupRepository,
    private readonly lessonsFacade: LessonsSubjectClassroomContract,
    private readonly enrollmentsFacade: EnrollmentsClassroomContract,
  ) {}

  async execute(input: RemoveCourseSubjectServiceInput): Promise<CourseMatrixOutput> {
    const repo = input.transaction
      ? this.courseRepository.withTransaction(input.transaction)
      : this.courseRepository;

    const course = await repo.findById(input.courseId);
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    }

    if (course.status !== 'ACTIVE') {
      throw AcademicCatalogDomainError.courseOrClassroomInvalid(
        `Course ${input.courseId} is not ACTIVE`,
      );
    }

    const subjectExists = course.subjects.some((s) => s.subjectId === input.subjectId);
    if (!subjectExists) {
      throw AcademicCatalogDomainError.subjectNotFound(input.courseId, input.subjectId);
    }

    const dependentSubjects = course.subjects.filter(
      (s) => s.subjectId !== input.subjectId && s.prerequisiteSubjectIds.includes(input.subjectId),
    );
    if (dependentSubjects.length > 0) {
      throw AcademicCatalogDomainError.subjectInUse(input.subjectId, [
        `Referenced as prerequisite by: ${dependentSubjects.map((s) => s.subjectId).join(', ')}`,
      ]);
    }

    const groupsPage = await this.classroomGroupRepository.findPage({
      page: 1,
      limit: 100,
      courseId: input.courseId,
    });
    const classroomGroupIds = groupsPage.items.map((g) => g.classroomGroupId);

    const [lessonCheck, enrollmentCheck] = await Promise.all([
      this.lessonsFacade.hasLessonsForSubjectInCourse({
        courseId: input.courseId,
        subjectId: input.subjectId,
        classroomGroupIds,
        correlationId: input.correlationId,
      }),
      this.enrollmentsFacade.hasActiveEnrollmentsForSubject({
        courseId: input.courseId,
        subjectId: input.subjectId,
        correlationId: input.correlationId,
      }),
    ]);

    const inUseReasons: string[] = [];
    if (lessonCheck.hasLinkedLessons) {
      inUseReasons.push(
        `Subject has ${lessonCheck.lessonCount} linked lesson(s) in course ${input.courseId}`,
      );
    }
    if (enrollmentCheck.hasActiveEnrollments) {
      inUseReasons.push(
        `Subject has ${enrollmentCheck.activeEnrollmentCount} active/pending enrollment(s) in course ${input.courseId}`,
      );
    }
    if (inUseReasons.length > 0) {
      throw AcademicCatalogDomainError.subjectInUse(input.subjectId, inUseReasons);
    }

    const previousStatus = course.status;
    course.removeSubject(input.subjectId);

    await repo.save(course, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: AcademicCatalogAuditEventType.COURSE_SUBJECT_REMOVED,
      previousStatus,
      newStatus: course.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      details: { subjectId: input.subjectId },
    });

    const snap = course.toSnapshot();
    return {
      courseId: snap.courseId,
      totalWorkloadHours: course.totalWorkloadHours,
      subjects: snap.subjects,
    };
  }
}