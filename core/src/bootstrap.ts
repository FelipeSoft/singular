import type { FastifyInstance } from 'fastify';
import type { TransactionContext } from './shared/transaction-context';
import type {
  AcademicCatalogLessonConsumerFacade,
} from './test-support/stub-academic-catalog-facade';
import type {
  AttendanceTrackingLessonConsumerFacade,
} from './test-support/stub-attendance-tracking-facade';
import type {
  EnrollmentsLessonConsumerFacade,
} from './test-support/stub-enrollments-facade';
import type {
  FileUploadLessonConsumerFacade,
} from './test-support/stub-file-upload-facade';
import type {
  ObjectStorageLessonConsumerFacade,
} from './test-support/stub-object-storage-facade';
import type {
  PeopleManagementTeacherValidationFacade,
} from './test-support/stub-lessons-people-management-facade';
import type { LessonsQueryFacade } from './modules/lessons/facades/lessons-query-facade';
import type { LessonRepository } from './modules/lessons/models/repositories/lesson-repository';
import {
  AttachLessonMaterialService,
  CancelLessonService,
  GetLessonDetailsService,
  ListTaughtLessonsHistoryService,
  MarkLessonAsTaughtService,
  RemoveLessonMaterialService,
  RemoveLessonService,
  ScheduleLessonService,
  UpdateLessonService,
} from './modules/lessons/models/services';
import { buildApp } from './app';

export interface BootstrapDependencies {
  lessonRepository: LessonRepository;
  lessonsQueryFacade: LessonsQueryFacade;
  academicCatalogFacade: AcademicCatalogLessonConsumerFacade;
  peopleManagementFacade: PeopleManagementTeacherValidationFacade;
  fileUploadFacade: FileUploadLessonConsumerFacade;
  storageFacade: ObjectStorageLessonConsumerFacade;
  enrollmentsFacade: EnrollmentsLessonConsumerFacade;
  attendanceTrackingFacade: AttendanceTrackingLessonConsumerFacade;
  transaction?: TransactionContext;
}

export function bootstrap(deps: BootstrapDependencies): FastifyInstance {
  const scheduleLesson = new ScheduleLessonService(
    deps.lessonRepository,
    deps.lessonsQueryFacade,
    deps.academicCatalogFacade,
    deps.peopleManagementFacade,
  );
  const updateLesson = new UpdateLessonService(deps.lessonRepository, deps.lessonsQueryFacade);
  const attachLessonMaterial = new AttachLessonMaterialService(
    deps.lessonRepository,
    deps.fileUploadFacade,
  );
  const removeLessonMaterial = new RemoveLessonMaterialService(
    deps.lessonRepository,
    deps.fileUploadFacade,
  );
  const markLessonAsTaught = new MarkLessonAsTaughtService(
    deps.lessonRepository,
    deps.enrollmentsFacade,
    deps.attendanceTrackingFacade,
  );
  const cancelLesson = new CancelLessonService(
    deps.lessonRepository,
    deps.attendanceTrackingFacade,
  );
  const removeLesson = new RemoveLessonService(deps.lessonRepository);
  const getLessonDetails = new GetLessonDetailsService(
    deps.lessonRepository,
    deps.enrollmentsFacade,
    deps.fileUploadFacade,
    deps.storageFacade,
  );
  const listTaughtLessonsHistory = new ListTaughtLessonsHistoryService(
    deps.lessonRepository,
    deps.enrollmentsFacade,
    deps.academicCatalogFacade,
  );

  return buildApp({
    lessons: {
      scheduleLesson,
      updateLesson,
      attachLessonMaterial,
      removeLessonMaterial,
      markLessonAsTaught,
      cancelLesson,
      removeLesson,
      getLessonDetails,
      listTaughtLessonsHistory,
      lessonRepository: deps.lessonRepository,
    },
  });
}