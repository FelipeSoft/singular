import type { FastifyInstance } from 'fastify';
import { bootstrap, type BootstrapDependencies } from '../bootstrap';
import { LessonsQueryFacade } from '../modules/lessons/facades/lessons-query-facade';
import { Lesson, type LessonProps, type LessonStatus } from '../modules/lessons/models/domain/lesson';
import type {
  LessonAuditMetadata,
  LessonListFilter,
  LessonReportQueryFilter,
  LessonRepository,
  LessonScheduleConflictQuery,
  ProcessedLessonOperation,
  TaughtLessonsHistoryFilter,
} from '../modules/lessons/models/repositories/lesson-repository';
import type { TransactionContext } from '../shared/transaction-context';
import { AcademicCatalogLessonConsumerFacade } from './stub-academic-catalog-facade';
import { StubAttendanceTrackingFacade } from './stub-attendance-tracking-facade';
import { StubEnrollmentsFacade } from './stub-enrollments-facade';
import { StubFileUploadFacade } from './stub-file-upload-facade';
import { StubLessonsPeopleManagementFacade } from './stub-lessons-people-management-facade';
import { StubObjectStorageFacade } from './stub-object-storage-facade';

class HarnessLessonRepository implements LessonRepository {
  private readonly items = new Map<string, LessonProps>();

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
    _filter: LessonReportQueryFilter,
  ): Promise<{ lessons: Lesson[]; totalCount: number }> {
    return { lessons: [], totalCount: 0 };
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
        (snap) =>
          snap.memberId === memberId &&
          (snap.status ?? 'SCHEDULED') === 'SCHEDULED' &&
          (!fromDate || snap.scheduledFor >= fromDate),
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

  async create(lesson: Lesson, _auditMetadata: LessonAuditMetadata): Promise<Lesson> {
    const snap = lesson.toSnapshot();
    this.items.set(snap.lessonId, snap);
    return Lesson.with(snap);
  }

  async save(lesson: Lesson, _auditMetadata?: LessonAuditMetadata): Promise<void> {
    const snap = lesson.toSnapshot();
    this.items.set(snap.lessonId, snap);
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

export interface TestActorHeaders {
  userId?: string;
  role?: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
  memberId?: string | null;
  correlationId?: string;
  idempotencyKey?: string;
}

export interface HttpTestHarness {
  app: FastifyInstance;
  deps: BootstrapDependencies & {
    lessonRepository: HarnessLessonRepository;
    lessonsQueryFacade: LessonsQueryFacade;
    academicCatalogFacade: AcademicCatalogLessonConsumerFacade;
    peopleManagementFacade: StubLessonsPeopleManagementFacade;
    fileUploadFacade: StubFileUploadFacade;
    storageFacade: StubObjectStorageFacade;
    enrollmentsFacade: StubEnrollmentsFacade;
    attendanceTrackingFacade: StubAttendanceTrackingFacade;
  };
  buildHeaders: (actor?: TestActorHeaders) => Record<string, string>;
  close: () => Promise<void>;
}

export function createHttpTestHarness(): HttpTestHarness {
  const lessonRepository = new HarnessLessonRepository();
  const lessonsQueryFacade = new LessonsQueryFacade(lessonRepository);
  const academicCatalogFacade = new AcademicCatalogLessonConsumerFacade();
  const peopleManagementFacade = new StubLessonsPeopleManagementFacade();
  const fileUploadFacade = new StubFileUploadFacade();
  const storageFacade = new StubObjectStorageFacade();
  const enrollmentsFacade = new StubEnrollmentsFacade();
  const attendanceTrackingFacade = new StubAttendanceTrackingFacade();

  const deps: HttpTestHarness['deps'] = {
    lessonRepository,
    lessonsQueryFacade,
    academicCatalogFacade,
    peopleManagementFacade,
    fileUploadFacade,
    storageFacade,
    enrollmentsFacade,
    attendanceTrackingFacade,
  };

  const app = bootstrap(deps);

  const buildHeaders = (actor: TestActorHeaders = {}): Record<string, string> => {
    const headers: Record<string, string> = {
      'x-actor-user-id': actor.userId ?? '11111111-1111-4111-8111-111111111111',
      'x-actor-role': actor.role ?? 'TEACHER',
      'x-correlation-id': actor.correlationId ?? '22222222-2222-4222-8222-222222222222',
      'x-idempotency-key': actor.idempotencyKey ?? '33333333-3333-4333-8333-333333333333',
    };

    if (actor.memberId !== null) {
      headers['x-actor-member-id'] =
        actor.memberId ?? '44444444-4444-4444-8444-444444444444';
    }

    return headers;
  };

  const close = async (): Promise<void> => {
    await app.close();
  };

  return {
    app,
    deps,
    buildHeaders,
    close,
  };
}

export type { LessonStatus };