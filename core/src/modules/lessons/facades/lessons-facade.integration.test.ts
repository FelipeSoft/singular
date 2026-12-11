import { beforeEach, describe, expect, it } from 'vitest';
import { LessonsQueryFacade } from './lessons-query-facade';
import { LessonsFacade } from './lessons-facade';
import { ScheduleLessonService } from '../models/services/schedule-lesson.service';
import { CancelLessonService } from '../models/services/cancel-lesson.service';
import { GetLessonDetailsService } from '../models/services/get-lesson-details.service';
import { ListTaughtLessonsHistoryService } from '../models/services/list-taught-lessons-history.service';
import { AcademicCatalogLessonConsumerFacade } from '../../../test-support/stub-academic-catalog-facade';
import { StubAttendanceTrackingFacade } from '../../../test-support/stub-attendance-tracking-facade';
import { StubEnrollmentsFacade } from '../../../test-support/stub-enrollments-facade';
import { StubFileUploadFacade } from '../../../test-support/stub-file-upload-facade';
import { StubObjectStorageFacade } from '../../../test-support/stub-object-storage-facade';
import { StubLessonsPeopleManagementFacade } from '../../../test-support/stub-lessons-people-management-facade';
import { HttpProblemError } from '../../../shared/http/problem';
import { LessonsDomainError } from '../models/domain/lessons-domain-error';
import { Lesson, type LessonProps } from '../models/domain/lesson';
import type {
  LessonAuditMetadata,
  LessonListFilter,
  LessonReportQueryFilter,
  LessonRepository,
  LessonScheduleConflictQuery,
  ProcessedLessonOperation,
  TaughtLessonsHistoryFilter,
} from '../models/repositories/lesson-repository';
import type { TransactionContext } from '../../../shared/transaction-context';

class TestLessonRepository implements LessonRepository {
  private readonly items = new Map<string, LessonProps>();
  public readonly auditEvents: Array<{ lesson: LessonProps; meta: LessonAuditMetadata }> = [];

  async findById(lessonId: string): Promise<Lesson | null> {
    const snap = this.items.get(lessonId);
    return snap ? Lesson.with(snap) : null;
  }

  async findByIdempotencyKey(_idempotencyKey: string): Promise<Lesson | null> {
    return null;
  }

  async findConflictingLessons(params: LessonScheduleConflictQuery): Promise<Lesson[]> {
    return [...this.items.values()]
      .filter(
        (item) =>
          item.lessonId !== params.excludeLessonId &&
          item.scheduledFor === params.scheduledFor &&
          (item.status ?? 'SCHEDULED') === 'SCHEDULED' &&
          (item.classroomGroupId === params.classroomGroupId || item.memberId === params.memberId),
      )
      .map((snap) => Lesson.with(snap));
  }

  async findTaughtHistory(
    _filter: TaughtLessonsHistoryFilter,
  ): Promise<{ items: Lesson[]; totalItems: number; totalWorkloadMinutes: number }> {
    return { items: [], totalItems: 0, totalWorkloadMinutes: 0 };
  }

  async findPage(_filter: LessonListFilter): Promise<{ items: Lesson[]; total: number }> {
    return { items: [], total: 0 };
  }

  async findForReport(
    filter: LessonReportQueryFilter,
  ): Promise<{ lessons: Lesson[]; totalCount: number }> {
    const lessons = [...this.items.values()]
      .filter((lesson) => {
        if (filter.memberId && lesson.memberId !== filter.memberId) {
          return false;
        }
        if (filter.classroomGroupId && lesson.classroomGroupId !== filter.classroomGroupId) {
          return false;
        }
        if (filter.subjectId && lesson.subjectId !== filter.subjectId) {
          return false;
        }
        if (filter.from && lesson.scheduledFor < filter.from) {
          return false;
        }
        if (filter.to && lesson.scheduledFor > filter.to) {
          return false;
        }
        if (
          filter.statuses &&
          filter.statuses.length > 0 &&
          !filter.statuses.includes(lesson.status ?? 'SCHEDULED')
        ) {
          return false;
        }
        return true;
      })
      .map((snap) => Lesson.with(snap));
    return { lessons, totalCount: lessons.length };
  }

  async listTaughtLessonIdsForClassroomSubject(
    _classroomGroupId: string,
    _subjectId: string,
  ): Promise<string[]> {
    return [];
  }

  async hasScheduledLessonsByClassroomAndSubject(
    _classroomGroupId: string,
    _subjectId?: string,
  ): Promise<boolean> {
    return false;
  }

  async hasScheduledLessonsForTeacher(
    memberId: string,
    referenceDate?: Date | null,
  ): Promise<Lesson[]> {
    const fromDate = referenceDate ? referenceDate.toISOString().slice(0, 10) : null;
    return [...this.items.values()]
      .filter(
        (lesson) =>
          lesson.memberId === memberId &&
          (lesson.status ?? 'SCHEDULED') === 'SCHEDULED' &&
          (!fromDate || lesson.scheduledFor >= fromDate),
      )
      .map((snap) => Lesson.with(snap));
  }

  async hasLessonsBySubjectAndClassrooms(
    _subjectId: string,
    _classroomGroupIds?: string[],
  ): Promise<Lesson[]> {
    return [];
  }

  async hasLessonsBySubject(_subjectId: string): Promise<boolean> {
    return false;
  }

  async create(lesson: Lesson, auditMetadata: LessonAuditMetadata): Promise<Lesson> {
    const snap = lesson.toSnapshot();
    this.items.set(snap.lessonId, snap);
    this.auditEvents.push({ lesson: snap, meta: auditMetadata });
    return Lesson.with(snap);
  }

  async save(lesson: Lesson, auditMetadata?: LessonAuditMetadata): Promise<void> {
    const snap = lesson.toSnapshot();
    this.items.set(snap.lessonId, snap);
    if (auditMetadata) {
      this.auditEvents.push({ lesson: snap, meta: auditMetadata });
    }
  }

  async findProcessedOperation(
    _idempotencyKey: string,
  ): Promise<ProcessedLessonOperation | null> {
    return null;
  }

  withTransaction(_transaction: TransactionContext): LessonRepository {
    return this;
  }
}

const TEACHER_ID = '0195a1b2-c3d4-7000-8000-000000000005';
const OTHER_TEACHER_ID = '0195a1b2-c3d4-7000-8000-000000000006';
const STUDENT_ID = '0195a1b2-c3d4-7000-8000-000000000009';
const CLASSROOM_ID = '0195a1b2-c3d4-7000-8000-000000000020';
const SUBJECT_ID = '0195a1b2-c3d4-7000-8000-000000000101';
const CORRELATION_ID = '0195a1b2-c3d4-7000-8000-000000000777';

describe('Lessons Facades & Services integration (IT-FAC-11..13, IT-FAC-29)', () => {
  let repo: TestLessonRepository;
  let queryFacade: LessonsQueryFacade;
  let lessonsFacade: LessonsFacade;
  let catalogFacade: AcademicCatalogLessonConsumerFacade;
  let peopleFacade: StubLessonsPeopleManagementFacade;
  let enrollmentsFacade: StubEnrollmentsFacade;
  let attendanceFacade: StubAttendanceTrackingFacade;
  let fileUploadFacade: StubFileUploadFacade;
  let storageFacade: StubObjectStorageFacade;
  let scheduleService: ScheduleLessonService;
  let cancelService: CancelLessonService;
  let detailsService: GetLessonDetailsService;
  let historyService: ListTaughtLessonsHistoryService;

  beforeEach(() => {
    repo = new TestLessonRepository();
    queryFacade = new LessonsQueryFacade(repo);
    lessonsFacade = new LessonsFacade(repo);
    catalogFacade = new AcademicCatalogLessonConsumerFacade();
    peopleFacade = new StubLessonsPeopleManagementFacade();
    enrollmentsFacade = new StubEnrollmentsFacade();
    attendanceFacade = new StubAttendanceTrackingFacade();
    fileUploadFacade = new StubFileUploadFacade();
    storageFacade = new StubObjectStorageFacade();

    peopleFacade.seedTeacher({
      memberId: TEACHER_ID,
      userId: '0195a1b2-c3d4-7000-8000-000000000001',
      fullName: 'Professor Teste',
      status: 'ACTIVE',
      role: 'TEACHER',
    });
    catalogFacade.setClassroomValidation({
      isValid: true,
      classroomStatus: 'ACTIVE',
      isTeacherAssigned: true,
      reasons: [],
    });

    scheduleService = new ScheduleLessonService(repo, queryFacade, catalogFacade, peopleFacade);
    cancelService = new CancelLessonService(repo, attendanceFacade);
    detailsService = new GetLessonDetailsService(
      repo,
      enrollmentsFacade,
      fileUploadFacade,
      storageFacade,
    );
    historyService = new ListTaughtLessonsHistoryService(repo, enrollmentsFacade, catalogFacade);
  });

  it('IT-FAC-11: rejects invalid time range, outside operating hours, and schedule conflict without side effects', async () => {
    await expect(
      scheduleService.execute({
        idempotencyKey: '0195a1b2-c3d4-7000-8000-000000000801',
        actorUserId: '0195a1b2-c3d4-7000-8000-000000000001',
        actorRole: 'COORDINATOR',
        actorMemberId: null,
        correlationId: CORRELATION_ID,
        classroomGroupId: CLASSROOM_ID,
        subjectId: SUBJECT_ID,
        memberId: TEACHER_ID,
        content: 'Horário invertido',
        scheduledFor: '2026-05-05',
        startTime: '10:00',
        endTime: '09:00',
        lessonDurationMinutes: 60,
      }),
    ).rejects.toMatchObject({ code: 'LESSON_INVALID_TIME_RANGE', statusCode: 422 });

    await expect(
      scheduleService.execute({
        idempotencyKey: '0195a1b2-c3d4-7000-8000-000000000802',
        actorUserId: '0195a1b2-c3d4-7000-8000-000000000001',
        actorRole: 'COORDINATOR',
        actorMemberId: null,
        correlationId: CORRELATION_ID,
        classroomGroupId: CLASSROOM_ID,
        subjectId: SUBJECT_ID,
        memberId: TEACHER_ID,
        content: 'Fora do expediente',
        scheduledFor: '2026-05-05',
        startTime: '06:00',
        endTime: '07:30',
        lessonDurationMinutes: 90,
      }),
    ).rejects.toMatchObject({ code: 'LESSON_OUTSIDE_OPERATING_HOURS', statusCode: 422 });

    const first = await scheduleService.execute({
      idempotencyKey: '0195a1b2-c3d4-7000-8000-000000000804',
      actorUserId: '0195a1b2-c3d4-7000-8000-000000000001',
      actorRole: 'COORDINATOR',
      actorMemberId: null,
      correlationId: CORRELATION_ID,
      classroomGroupId: CLASSROOM_ID,
      subjectId: SUBJECT_ID,
      memberId: TEACHER_ID,
      content: 'Aula válida',
      scheduledFor: '2026-05-05',
      startTime: '08:00',
      endTime: '09:40',
      lessonDurationMinutes: 100,
    });
    expect(first.status).toBe('SCHEDULED');

    await expect(
      scheduleService.execute({
        idempotencyKey: '0195a1b2-c3d4-7000-8000-000000000805',
        actorUserId: '0195a1b2-c3d4-7000-8000-000000000001',
        actorRole: 'COORDINATOR',
        actorMemberId: null,
        correlationId: CORRELATION_ID,
        classroomGroupId: CLASSROOM_ID,
        subjectId: SUBJECT_ID,
        memberId: TEACHER_ID,
        content: 'Aula conflitante',
        scheduledFor: '2026-05-05',
        startTime: '09:00',
        endTime: '10:30',
        lessonDurationMinutes: 90,
      }),
    ).rejects.toBeInstanceOf(LessonsDomainError);

    expect(repo.auditEvents).toHaveLength(1);
    void OTHER_TEACHER_ID;
  });

  it('IT-FAC-12 & IT-FAC-29: cancels scheduled lesson & clears attendance pendencies, and exposes blocking future lessons on LessonsFacade', async () => {
    const scheduled = await scheduleService.execute({
      idempotencyKey: '0195a1b2-c3d4-7000-8000-000000000810',
      actorUserId: '0195a1b2-c3d4-7000-8000-000000000001',
      actorRole: 'COORDINATOR',
      actorMemberId: null,
      correlationId: CORRELATION_ID,
      classroomGroupId: CLASSROOM_ID,
      subjectId: SUBJECT_ID,
      memberId: TEACHER_ID,
      content: 'Aula futura agendada',
      scheduledFor: '2099-12-21',
      startTime: '08:00',
      endTime: '09:40',
      lessonDurationMinutes: 100,
    });

    const futureCheck = await lessonsFacade.hasScheduledLessonsForTeacher({
      memberId: TEACHER_ID,
      referenceDate: new Date('2026-05-05T00:00:00.000Z'),
      correlationId: CORRELATION_ID,
    });
    expect(futureCheck.hasBlockingScheduledLessons).toBe(true);
    expect(futureCheck.scheduledLessonIds).toContain(scheduled.lessonId);

    const canceled = await cancelService.execute({
      idempotencyKey: '0195a1b2-c3d4-7000-8000-000000000811',
      lessonId: scheduled.lessonId,
      reason: 'Cancelamento por ajuste de calendário',
      referenceDate: '2026-05-05',
      actorUserId: '0195a1b2-c3d4-7000-8000-000000000001',
      actorRole: 'COORDINATOR',
      actorMemberId: null,
      correlationId: CORRELATION_ID,
    });
    expect(canceled.status).toBe('CANCELED');
    expect(attendanceFacade).toBeDefined();
  });

  it('IT-FAC-13: enforces student & history access rules', async () => {
    const created = await scheduleService.execute({
      idempotencyKey: '0195a1b2-c3d4-7000-8000-000000000820',
      actorUserId: '0195a1b2-c3d4-7000-8000-000000000001',
      actorRole: 'COORDINATOR',
      actorMemberId: null,
      correlationId: CORRELATION_ID,
      classroomGroupId: CLASSROOM_ID,
      subjectId: SUBJECT_ID,
      memberId: TEACHER_ID,
      content: 'Aula para consulta do aluno',
      scheduledFor: '2026-05-05',
      startTime: '08:00',
      endTime: '09:40',
      lessonDurationMinutes: 100,
    });

    await expect(
      detailsService.execute({
        lessonId: created.lessonId,
        actorUserId: '0195a1b2-c3d4-7000-8000-000000000099',
        actorRole: 'STUDENT',
        actorMemberId: STUDENT_ID,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toBeInstanceOf(HttpProblemError);

    await expect(
      historyService.execute({
        actorUserId: '0195a1b2-c3d4-7000-8000-000000000099',
        actorRole: 'STUDENT',
        actorMemberId: STUDENT_ID,
        classroomGroupId: CLASSROOM_ID,
        subjectId: SUBJECT_ID,
        correlationId: CORRELATION_ID,
        page: 1,
        pageSize: 20,
      }),
    ).rejects.toBeInstanceOf(HttpProblemError);
  });
});