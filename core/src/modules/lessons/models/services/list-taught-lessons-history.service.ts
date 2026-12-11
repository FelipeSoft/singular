import type { AcademicCatalogContract } from '../../../academic-catalog/facades/academic-catalog-operations-contract';
import type { ActiveStudentEnrollmentContract } from '../../../enrollments/facades/enrollments-contract';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../../shared/http/user-role';
import type { LessonProps } from '../domain/lesson';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface ListTaughtLessonsHistoryInput {
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  classroomGroupId?: string;
  subjectId?: string;
  teacherId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  pageSize: number;
}

export interface ListTaughtLessonsHistoryOutput {
  items: LessonProps[];
  totalItems: number;
  totalWorkloadMinutes: number;
}

export interface ListTaughtLessonsHistoryUseCase {
  execute(input: ListTaughtLessonsHistoryInput): Promise<ListTaughtLessonsHistoryOutput>;
}

export class ListTaughtLessonsHistoryService implements ListTaughtLessonsHistoryUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly enrollmentsFacade: Pick<ActiveStudentEnrollmentContract, 'validateActiveStudentEnrollment'>,
    private readonly academicCatalogFacade: Pick<AcademicCatalogContract, 'validateTeacherScope'>,
  ) {}

  async execute(input: ListTaughtLessonsHistoryInput): Promise<ListTaughtLessonsHistoryOutput> {
    if (input.actorRole === 'STUDENT') {
      if (!input.actorMemberId) {
        throw HttpProblemError.forbidden('You do not have permission to view lessons.');
      }
      if (!input.classroomGroupId || !input.subjectId) {
        throw HttpProblemError.forbidden('You do not have permission to view lessons.');
      }
      const enrollment = await this.enrollmentsFacade.validateActiveStudentEnrollment({
        studentId: input.actorMemberId,
        classroomGroupId: input.classroomGroupId,
        subjectId: input.subjectId,
        correlationId: input.correlationId,
      });
      if (!enrollment.hasActiveEnrollment) {
        throw HttpProblemError.forbidden('You do not have permission to view lessons.');
      }
    } else if (input.actorRole === 'TEACHER') {
      if (!input.actorMemberId) {
        throw HttpProblemError.forbidden('You do not have permission to view lessons.');
      }
      const scopeCheck = await this.academicCatalogFacade.validateTeacherScope({
        teacherId: input.actorMemberId,
        classroomGroupId: input.classroomGroupId ?? null,
        subjectId: input.subjectId ?? null,
        correlationId: input.correlationId,
      });
      if (!scopeCheck.isAuthorized) {
        throw HttpProblemError.forbidden('You do not have permission to view lessons.');
      }
    } else if (input.actorRole !== 'COORDINATOR' && input.actorRole !== 'ADMINISTRATIVE_STAFF') {
      throw HttpProblemError.forbidden('You do not have permission to view lessons.');
    }

    const memberIdFilter =
      input.actorRole === 'TEACHER'
        ? (input.teacherId ?? input.actorMemberId ?? undefined)
        : input.teacherId;

    const result = await this.lessonRepository.findTaughtHistory({
      ...(input.classroomGroupId !== undefined && { classroomGroupId: input.classroomGroupId }),
      ...(input.subjectId !== undefined && { subjectId: input.subjectId }),
      ...(memberIdFilter !== undefined && { memberId: memberIdFilter }),
      ...(input.startDate !== undefined && { startDate: input.startDate }),
      ...(input.endDate !== undefined && { endDate: input.endDate }),
      page: input.page,
      pageSize: input.pageSize,
    });

    return {
      items: result.items.map((lesson) => lesson.toSnapshot()),
      totalItems: result.totalItems,
      totalWorkloadMinutes: result.totalWorkloadMinutes,
    };
  }
}