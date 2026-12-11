import type { TransactionContext } from '../../../../shared/transaction-context';
import type {
  AcademicCatalogLessonConsumerFacade,
} from '../../../../test-support/stub-academic-catalog-facade';
import type {
  PeopleManagementTeacherValidationFacade,
} from '../../../../test-support/stub-lessons-people-management-facade';
import { HttpProblemError } from '../../../../shared/http/problem';
import type { UserRole } from '../../../identity-access-management/models/domain/user-role';
import type { LessonsQueryFacade } from '../../facades/lessons-query-facade';
import { Lesson, type LessonStatus } from '../domain/lesson';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type { LessonRepository } from '../repositories/lesson-repository';

export interface ScheduleLessonInput {
  idempotencyKey: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  classroomGroupId: string;
  subjectId: string;
  memberId: string;
  content: string;
  scheduledFor: string;
  startTime: string;
  endTime: string;
  lessonDurationMinutes: number;
  room?: string | null;
  transaction?: TransactionContext;
}

export interface ScheduleLessonOutput {
  lessonId: string;
  status: LessonStatus;
}

export interface ScheduleLessonUseCase {
  execute(input: ScheduleLessonInput): Promise<ScheduleLessonOutput>;
}

function parseMinutes(value: string): number {
  const parts = value.split(':').map(Number);
  return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
}

function isWithinOperatingHours(scheduledFor: string, startTime: string, endTime: string): boolean {
  const day = new Date(`${scheduledFor}T00:00:00Z`).getUTCDay();
  if (day === 0) {
    return false;
  }
  const startMin = parseMinutes(startTime);
  const endMin = parseMinutes(endTime);
  const earliest = 7 * 60;
  const latest = day === 6 ? 13 * 60 : 22 * 60 + 30;
  return startMin >= earliest && endMin <= latest;
}

export class ScheduleLessonService implements ScheduleLessonUseCase {
  constructor(
    private readonly lessonRepository: LessonRepository,
    private readonly lessonsQueryFacade: LessonsQueryFacade,
    private readonly academicCatalogFacade: AcademicCatalogLessonConsumerFacade,
    private readonly peopleManagementFacade: PeopleManagementTeacherValidationFacade,
  ) {}

  async execute(input: ScheduleLessonInput): Promise<ScheduleLessonOutput> {
    if (input.actorRole !== 'TEACHER' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to schedule lessons.');
    }

    if (input.actorRole === 'TEACHER' && (!input.actorMemberId || input.actorMemberId !== input.memberId)) {
      throw HttpProblemError.forbidden('You do not have permission to schedule lessons for another teacher.');
    }

    const startMin = parseMinutes(input.startTime);
    const endMin = parseMinutes(input.endTime);
    if (
      endMin <= startMin ||
      !Number.isInteger(input.lessonDurationMinutes) ||
      input.lessonDurationMinutes <= 0 ||
      endMin - startMin !== input.lessonDurationMinutes
    ) {
      throw LessonsDomainError.invalidTimeRange(input.startTime, input.endTime);
    }

    if (!isWithinOperatingHours(input.scheduledFor, input.startTime, input.endTime)) {
      throw LessonsDomainError.outsideOperatingHours(
        input.scheduledFor,
        input.startTime,
        input.endTime,
      );
    }

    const teacherValidation = await this.peopleManagementFacade.validateTeacherForAssignment({
      teacherId: input.memberId,
      correlationId: input.correlationId,
    });
    if (!teacherValidation.exists || !teacherValidation.isActive || !teacherValidation.isTeacher) {
      // Requer definição confirmada dos métodos estáticos de HttpProblemError para o erro 422/domínio
      throw HttpProblemError.forbidden('Teacher is not eligible to teach this lesson.');
    }

    const classroomValidation = await this.academicCatalogFacade.validateClassroomAndSubjectForLesson({
      classroomGroupId: input.classroomGroupId,
      subjectId: input.subjectId,
      teacherId: input.memberId,
      correlationId: input.correlationId,
    });
    if (!classroomValidation.isValid) {
      throw HttpProblemError.forbidden(
        classroomValidation.reasons?.[0] ?? 'Classroom or subject is invalid for this lesson.',
      );
    }

    const conflictResult = await this.lessonsQueryFacade.findScheduleConflicts({
      classroomGroupId: input.classroomGroupId,
      memberId: input.memberId,
      scheduledFor: input.scheduledFor,
      startTime: input.startTime,
      endTime: input.endTime,
      correlationId: input.correlationId,
    });
    if (conflictResult.hasConflict) {
      throw LessonsDomainError.scheduleConflict(
        input.scheduledFor,
        input.startTime,
        input.endTime,
      );
    }

    const lesson = Lesson.create({
      classroomGroupId: input.classroomGroupId,
      subjectId: input.subjectId,
      memberId: input.memberId,
      content: input.content.trim(),
      scheduledFor: input.scheduledFor,
      startTime: input.startTime,
      endTime: input.endTime,
      lessonDurationMinutes: input.lessonDurationMinutes,
      ...(input.room !== undefined && { room: input.room }),
    });

    const repo = input.transaction
      ? this.lessonRepository.withTransaction(input.transaction)
      : this.lessonRepository;

    await repo.save(lesson, {
      eventType: 'LessonScheduled',
      previousStatus: null,
      newStatus: lesson.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      lessonId: lesson.lessonId,
      status: lesson.status,
    };
  }
}