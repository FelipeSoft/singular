import type { AcademicCatalogContract } from '../../../academic-catalog/facades/academic-catalog-operations-contract';
import type { ActiveStudentEnrollmentContract } from '../../../enrollments/facades/enrollments-contract';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../../shared/http/user-role';
import type { LessonProps, LessonStatus } from '../domain/lesson';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface ListLessonsInput {
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  classroomGroupId?: string;
  subjectId?: string;
  memberId?: string;
  status?: LessonStatus;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

export interface ListLessonsOutput {
  items: LessonProps[];
  labels: Awaited<ReturnType<AcademicCatalogContract['getLessonDisplayLabels']>>['labels'];
  totalItems: number;
}

export interface ListLessonsUseCase {
  execute(input: ListLessonsInput): Promise<ListLessonsOutput>;
}

export class ListLessonsService implements ListLessonsUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly enrollmentsFacade: Pick<ActiveStudentEnrollmentContract, 'validateActiveStudentEnrollment'>,
    private readonly academicCatalogFacade: Pick<AcademicCatalogContract, 'validateTeacherScope' | 'getLessonDisplayLabels'>,
  ) {}

  async execute(input: ListLessonsInput): Promise<ListLessonsOutput> {
    let memberIdFilter = input.memberId;

    if (input.actorRole === 'STUDENT') {
      if (
        !input.actorMemberId ||
        (input.memberId !== undefined && input.memberId !== input.actorMemberId) ||
        !input.classroomGroupId ||
        !input.subjectId
      ) {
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
      if (
        !input.actorMemberId ||
        (input.memberId !== undefined && input.memberId !== input.actorMemberId)
      ) {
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
      memberIdFilter = input.actorMemberId;
    } else if (input.actorRole !== 'COORDINATOR' && input.actorRole !== 'ADMINISTRATIVE_STAFF') {
      throw HttpProblemError.forbidden('You do not have permission to view lessons.');
    }

    const result = await this.lessonRepository.findPage({
      ...(input.classroomGroupId !== undefined && { classroomGroupId: input.classroomGroupId }),
      ...(input.subjectId !== undefined && { subjectId: input.subjectId }),
      ...(memberIdFilter !== undefined && { memberId: memberIdFilter }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.startDate !== undefined && { startDate: input.startDate }),
      ...(input.endDate !== undefined && { endDate: input.endDate }),
      page: input.page,
      limit: input.limit,
    });

    const selections = [...new Map(
      result.items.map((lesson) => [
        `${lesson.classroomGroupId.toLowerCase()}:${lesson.subjectId.toLowerCase()}`,
        { classroomGroupId: lesson.classroomGroupId, subjectId: lesson.subjectId },
      ]),
    ).values()];
    const { labels } = selections.length > 0
      ? await this.academicCatalogFacade.getLessonDisplayLabels({
          selections,
          correlationId: input.correlationId,
        })
      : { labels: [] };

    return {
      items: result.items.map((lesson) => lesson.toSnapshot()),
      labels,
      totalItems: result.total,
    };
  }
}
