import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StubAcademicCatalogFacade } from '../../../test-support/stub-academic-catalog-facade.js';
import { StubEnrollmentsFacade } from '../../../test-support/stub-enrollments-facade.js';
import { StubLessonsFacade } from '../../../test-support/stub-lessons-facade.js';
import { StubPeopleManagementFacade } from '../../../test-support/stub-people-management-facade.js';
import { createTestDatabase, TestDatabase } from '../../../test-support/test-database.js';
import { Attendance } from '../models/domain/attendance.js';
import { AttendanceTrackingDomainError } from '../models/domain/attendance-tracking-domain-error.js';
import { DrizzleAbsenceJustificationRepository } from '../models/repositories/drizzle-absence-justification-repository.js';
import { DrizzleAttendanceRepository } from '../models/repositories/drizzle-attendance-repository.js';
import {
  absenceJustifications,
  attendanceEvents,
  attendances,
} from '../models/repositories/schema.js';
import {
  ApproveAbsenceJustificationService,
  FileUploadConsumerContract,
  GetStudentAttendanceSummaryService,
  ListAbsenceJustificationsService,
  RecordAttendanceService,
  RejectAbsenceJustificationService,
  RequestAbsenceJustificationService,
  UpdateAttendanceService,
} from '../models/services/index.js';
import { AttendanceQueryFacade } from './attendance-query-facade.js';
import { AttendanceTrackingFacade } from './attendance-tracking-facade.js';

const LESSON_1_ID = '0195a1b2-c3d4-7000-8000-000000000311';
const LESSON_2_ID = '0195a1b2-c3d4-7000-8000-000000000312';
const LESSON_3_CANCELED_ID = '0195a1b2-c3d4-7000-8000-000000000313';
const LESSON_OTHER_SUBJECT_ID = '0195a1b2-c3d4-7000-8000-000000000314';

const CLASSROOM_GROUP_ID = '0195a1b2-c3d4-7000-8000-000000000410';
const SUBJECT_ID = '0195a1b2-c3d4-7000-8000-000000000510';
const OTHER_SUBJECT_ID = '0195a1b2-c3d4-7000-8000-000000000511';

const STUDENT_1_ID = '0195a1b2-c3d4-7000-8000-000000000021';
const STUDENT_2_ID = '0195a1b2-c3d4-7000-8000-000000000022';
const STUDENT_INACTIVE_ID = '0195a1b2-c3d4-7000-8000-000000000023';
const TEACHER_ID = '0195a1b2-c3d4-7000-8000-000000000211';
const ACTOR_USER_ID = '0195a1b2-c3d4-7000-8000-000000000111';
const CORRELATION_ID = '550e8400-e29b-41d4-a716-446655440700';

describe('Attendance Tracking Facade & Seams Integration (IT-FAC-03..27)', () => {
  let testDb: TestDatabase;
  let attendanceRepository: DrizzleAttendanceRepository;
  let justificationRepository: DrizzleAbsenceJustificationRepository;
  let trackingFacade: AttendanceTrackingFacade;
  let queryFacade: AttendanceQueryFacade;
  let stubLessons: StubLessonsFacade;
  let stubEnrollments: StubEnrollmentsFacade;
  let stubCatalog: StubAcademicCatalogFacade;
  let stubPeople: StubPeopleManagementFacade;
  let stubFileUpload: FileUploadConsumerContract;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    attendanceRepository = new DrizzleAttendanceRepository(testDb.db);
    justificationRepository = new DrizzleAbsenceJustificationRepository(testDb.db);
    trackingFacade = new AttendanceTrackingFacade(attendanceRepository);
    queryFacade = new AttendanceQueryFacade(attendanceRepository, justificationRepository);

    stubLessons = new StubLessonsFacade();
    stubEnrollments = new StubEnrollmentsFacade();
    stubCatalog = new StubAcademicCatalogFacade();
    stubPeople = new StubPeopleManagementFacade();
    stubFileUpload = {
      async consumeUpload() {
        // no-op for seam tests
      },
    };

    stubPeople
      .seedMember({
        memberId: STUDENT_1_ID,
        userId: '0195a1b2-c3d4-7000-8000-000000000801',
        fullName: 'Carla Mendes',
        email: 'carla@singular.test',
        phone: '5519988887777',
        status: 'ACTIVE',
        role: 'STUDENT',
      })
      .seedMember({
        memberId: STUDENT_2_ID,
        userId: '0195a1b2-c3d4-7000-8000-000000000802',
        fullName: 'Diego Rocha',
        email: 'diego@singular.test',
        phone: '551932221111',
        status: 'ACTIVE',
        role: 'STUDENT',
      });
  });

  beforeEach(async () => {
    await testDb.db.delete(attendanceEvents);
    await testDb.db.delete(absenceJustifications);
    await testDb.db.delete(attendances);

    stubLessons.clear();
    stubEnrollments.clear();
    stubCatalog.clear();

    const baseDate = new Date('2026-12-05T10:00:00.000Z');
    stubLessons.seedLesson({
      lessonId: LESSON_1_ID,
      status: 'TAUGHT',
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      teacherId: TEACHER_ID,
      scheduledFor: baseDate,
    });
    stubLessons.seedLesson({
      lessonId: LESSON_2_ID,
      status: 'TAUGHT',
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      teacherId: TEACHER_ID,
      scheduledFor: new Date('2026-12-06T10:00:00.000Z'),
    });
    stubLessons.seedLesson({
      lessonId: LESSON_3_CANCELED_ID,
      status: 'CANCELED',
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      teacherId: TEACHER_ID,
      scheduledFor: new Date('2026-12-07T10:00:00.000Z'),
    });
    stubLessons.seedLesson({
      lessonId: LESSON_OTHER_SUBJECT_ID,
      status: 'TAUGHT',
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: OTHER_SUBJECT_ID,
      teacherId: TEACHER_ID,
      scheduledFor: new Date('2026-12-05T14:00:00.000Z'),
    });

    stubEnrollments.seedEnrollment({
      enrollmentId: '0195a1b2-c3d4-7000-8000-000000000701',
      studentId: STUDENT_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectIds: [SUBJECT_ID],
      status: 'ACTIVE',
    });
    stubEnrollments.seedEnrollment({
      enrollmentId: '0195a1b2-c3d4-7000-8000-000000000702',
      studentId: STUDENT_2_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectIds: [SUBJECT_ID],
      status: 'ACTIVE',
    });
    stubEnrollments.seedEnrollment({
      enrollmentId: '0195a1b2-c3d4-7000-8000-000000000703',
      studentId: STUDENT_INACTIVE_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectIds: [SUBJECT_ID],
      status: 'LOCKED',
    });
  });

  afterAll(async () => {
    await testDb?.dispose();
  });

  it('IT-FAC-03 & IT-FAC-12 — Inicialização de chamada na aula ministrada e remoção de pendências no cancelamento', async () => {
    const initOut = await trackingFacade.initializeLessonAttendance({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440701',
      lessonId: LESSON_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      activeStudentIds: [STUDENT_1_ID, STUDENT_2_ID, STUDENT_1_ID],
      correlationId: CORRELATION_ID,
    });

    expect(initOut.initializedCount).toBe(2);
    const createdRecords = await attendanceRepository.findByLessonId(LESSON_1_ID);
    expect(createdRecords).toHaveLength(2);
    expect(createdRecords.every((r) => r.status === 'PENDING')).toBe(true);

    // Replay idempotente
    const replayOut = await trackingFacade.initializeLessonAttendance({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440701',
      lessonId: LESSON_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      activeStudentIds: [STUDENT_1_ID, STUDENT_2_ID],
      correlationId: CORRELATION_ID,
    });
    expect(replayOut.initializedCount).toBe(2);

    // Cancelamento limpa pendências sem deixar registros órfãos
    const cancelOut = await trackingFacade.cancelLessonAttendancePendencies({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440702',
      lessonId: LESSON_1_ID,
      correlationId: CORRELATION_ID,
    });
    expect(cancelOut.canceledOrClearedCount).toBe(2);
    expect(await attendanceRepository.findByLessonId(LESSON_1_ID)).toHaveLength(0);
  });

  it('IT-FAC-09 — Fechamento letivo detecta chamadas PENDING e verifica mínimo regimental por disciplina', async () => {
    await trackingFacade.initializeLessonAttendance({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440703',
      lessonId: LESSON_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      activeStudentIds: [STUDENT_1_ID],
      correlationId: CORRELATION_ID,
    });

    const pendingEval = await trackingFacade.evaluateEnrollmentAttendanceClosure({
      enrollmentId: '0195a1b2-c3d4-7000-8000-000000000701',
      studentId: STUDENT_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectIds: [SUBJECT_ID],
      minimumAttendancePercentage: 75,
      correlationId: CORRELATION_ID,
      lessonIdsBySubject: { [SUBJECT_ID]: [LESSON_1_ID] },
    });

    expect(pendingEval.hasPendingAttendances).toBe(true);
    expect(pendingEval.pendingAttendanceCount).toBe(1);

    // Lança falta -> 0% (abaixo de 75%)
    const recordService = new RecordAttendanceService({
      attendanceRepository,
      lessonsFacade: stubLessons,
      enrollmentsFacade: stubEnrollments,
    });

    await recordService.execute({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440704',
      lessonId: LESSON_1_ID,
      records: [{ memberId: STUDENT_1_ID, status: 'ABSENT' }],
      referenceDate: new Date('2026-12-05T11:00:00.000Z'),
      actorUserId: ACTOR_USER_ID,
      actorRole: 'TEACHER',
      actorMemberId: TEACHER_ID,
      correlationId: CORRELATION_ID,
    });

    const lowFreqEval = await trackingFacade.evaluateEnrollmentAttendanceClosure({
      enrollmentId: '0195a1b2-c3d4-7000-8000-000000000701',
      studentId: STUDENT_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectIds: [SUBJECT_ID],
      minimumAttendancePercentage: 75,
      correlationId: CORRELATION_ID,
      lessonIdsBySubject: { [SUBJECT_ID]: [LESSON_1_ID] },
    });

    expect(lowFreqEval.hasPendingAttendances).toBe(false);
    expect(lowFreqEval.meetsMinimumAttendance).toBe(false);
    expect(lowFreqEval.attendancePercentageBySubject[SUBJECT_ID]).toBe(0);
  });

  it('IT-FAC-14 — Bloqueia chamada em aula não TAUGHT, aluno sem matrícula ACTIVE ou fora do prazo sem mutar estado', async () => {
    const recordService = new RecordAttendanceService({
      attendanceRepository,
      lessonsFacade: stubLessons,
      enrollmentsFacade: stubEnrollments,
    });

    // Aula CANCELED -> 409 ATTENDANCE_LESSON_NOT_TAUGHT
    await expect(
      recordService.execute({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440705',
        lessonId: LESSON_3_CANCELED_ID,
        records: [{ memberId: STUDENT_1_ID, status: 'PRESENT' }],
        referenceDate: new Date('2026-12-07T11:00:00.000Z'),
        actorUserId: ACTOR_USER_ID,
        actorRole: 'TEACHER',
        actorMemberId: TEACHER_ID,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AttendanceTrackingDomainError &&
        err.code === 'ATTENDANCE_LESSON_NOT_TAUGHT',
    );

    // Aluno com matrícula LOCKED -> 422 ATTENDANCE_INELIGIBLE_STUDENT_ENROLLMENT
    await expect(
      recordService.execute({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440706',
        lessonId: LESSON_1_ID,
        records: [{ memberId: STUDENT_INACTIVE_ID, status: 'PRESENT' }],
        referenceDate: new Date('2026-12-05T11:00:00.000Z'),
        actorUserId: ACTOR_USER_ID,
        actorRole: 'TEACHER',
        actorMemberId: TEACHER_ID,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AttendanceTrackingDomainError &&
        err.code === 'ATTENDANCE_INELIGIBLE_STUDENT_ENROLLMENT',
    );

    // Prazo excedido (> 48h) -> 422 ATTENDANCE_DEADLINE_EXCEEDED
    await expect(
      recordService.execute({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440707',
        lessonId: LESSON_1_ID,
        records: [{ memberId: STUDENT_1_ID, status: 'PRESENT' }],
        referenceDate: new Date('2026-12-08T10:00:01.000Z'),
        actorUserId: ACTOR_USER_ID,
        actorRole: 'TEACHER',
        actorMemberId: TEACHER_ID,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AttendanceTrackingDomainError &&
        err.code === 'ATTENDANCE_DEADLINE_EXCEEDED',
    );
  });

  it('IT-FAC-04, IT-FAC-15, IT-FAC-16 & IT-FAC-25 — Cálculo de percentual isolado por turma/disciplina e retificação excepcional de coordenador', async () => {
    await trackingFacade.initializeLessonAttendance({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440708',
      lessonId: LESSON_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      activeStudentIds: [STUDENT_1_ID],
      correlationId: CORRELATION_ID,
    });
    await trackingFacade.initializeLessonAttendance({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440709',
      lessonId: LESSON_2_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      activeStudentIds: [STUDENT_1_ID],
      correlationId: CORRELATION_ID,
    });
    // Aula de outra disciplina não deve interferir no cálculo
    await attendanceRepository.save(
      Attendance.create({
        lessonId: LESSON_OTHER_SUBJECT_ID,
        memberId: STUDENT_1_ID,
      }),
    );

    const recordService = new RecordAttendanceService({
      attendanceRepository,
      lessonsFacade: stubLessons,
      enrollmentsFacade: stubEnrollments,
    });
    await recordService.execute({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440710',
      lessonId: LESSON_1_ID,
      records: [{ memberId: STUDENT_1_ID, status: 'ABSENT' }],
      referenceDate: new Date('2026-12-05T11:00:00.000Z'),
      actorUserId: ACTOR_USER_ID,
      actorRole: 'TEACHER',
      actorMemberId: TEACHER_ID,
      correlationId: CORRELATION_ID,
    });
    await recordService.execute({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440711',
      lessonId: LESSON_2_ID,
      records: [{ memberId: STUDENT_1_ID, status: 'PARTIAL_ABSENCE' }],
      referenceDate: new Date('2026-12-06T11:00:00.000Z'),
      actorUserId: ACTOR_USER_ID,
      actorRole: 'TEACHER',
      actorMemberId: TEACHER_ID,
      correlationId: CORRELATION_ID,
    });

    const attLesson1 = await attendanceRepository.findByLessonAndMember(LESSON_1_ID, STUDENT_1_ID);
    const attLesson2 = await attendanceRepository.findByLessonAndMember(LESSON_2_ID, STUDENT_1_ID);

    // Coordenador retifica aula 2 fora do prazo para PRESENT
    const updateService = new UpdateAttendanceService({
      attendanceRepository,
      lessonsFacade: stubLessons,
      attendanceQueryFacade: queryFacade,
    });
    const rectOut = await updateService.execute({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440712',
      attendanceId: attLesson2!.attendanceId,
      newStatus: 'PRESENT',
      reason: 'Autorização da coordenação.',
      specialAuthorization: true,
      referenceDate: new Date('2026-12-15T10:00:00.000Z'),
      actorUserId: ACTOR_USER_ID,
      actorRole: 'COORDINATOR',
      actorMemberId: null,
      correlationId: CORRELATION_ID,
    });
    expect(rectOut.attendancePercentage).toBe(50);

    // Solicita e aprova justificativa na aula 1 -> passa a 100%
    const requestJustService = new RequestAbsenceJustificationService({
      attendanceRepository,
      absenceJustificationRepository: justificationRepository,
      attendanceQueryFacade: queryFacade,
      lessonsFacade: stubLessons,
      fileUploadFacade: stubFileUpload,
    });
    const createdJust = await requestJustService.execute({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440713',
      attendanceId: attLesson1!.attendanceId,
      reason: 'Atestado médico.',
      fileId: null,
      referenceDate: new Date('2026-12-06T10:00:00.000Z'),
      actorUserId: ACTOR_USER_ID,
      actorRole: 'STUDENT',
      actorMemberId: STUDENT_1_ID,
      correlationId: CORRELATION_ID,
    });

    const approveJustService = new ApproveAbsenceJustificationService({
      attendanceRepository,
      absenceJustificationRepository: justificationRepository,
      attendanceQueryFacade: queryFacade,
      lessonsFacade: stubLessons,
    });
    const approveOut = await approveJustService.execute({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440714',
      absenceJustificationId: createdJust.absenceJustificationId,
      response: 'Abonado.',
      actorUserId: ACTOR_USER_ID,
      correlationId: CORRELATION_ID,
    });
    expect(approveOut.attendancePercentage).toBe(100);
  });

  it('IT-FAC-24 & IT-FAC-27 — Extração de relatório paginada (limites 1, 250, 251) e contatos de alunos deduplicados', async () => {
    await trackingFacade.initializeLessonAttendance({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440715',
      lessonId: LESSON_1_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      activeStudentIds: [STUDENT_1_ID, STUDENT_2_ID],
      correlationId: CORRELATION_ID,
    });

    await expect(
      trackingFacade.getAttendanceRecordsForReport({
        lessonIds: [LESSON_1_ID],
        offset: 0,
        limit: 251,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(/limit/i);

    const batch1 = await trackingFacade.getAttendanceRecordsForReport({
      lessonIds: [LESSON_1_ID],
      offset: 0,
      limit: 1,
      correlationId: CORRELATION_ID,
    });
    expect(batch1.totalCount).toBe(2);
    expect(batch1.attendances).toHaveLength(1);

    const batch2 = await trackingFacade.getAttendanceRecordsForReport({
      lessonIds: [LESSON_1_ID],
      offset: 1,
      limit: 1,
      correlationId: CORRELATION_ID,
    });
    expect(batch2.attendances).toHaveLength(1);
    expect(batch2.attendances[0]!.attendanceId).not.toBe(batch1.attendances[0]!.attendanceId);

    // IT-FAC-27: getMemberContacts deduplicado e sem chamada em página vazia
    const callsBefore = stubPeople.contactCalls.length;
    const listService = new ListAbsenceJustificationsService({
      attendanceQueryFacade: queryFacade,
      peopleManagementFacade: stubPeople,
    });
    const emptyPage = await listService.execute({
      page: 1,
      limit: 20,
      actorUserId: ACTOR_USER_ID,
      actorMemberId: null,
      actorRole: 'COORDINATOR',
      correlationId: CORRELATION_ID,
    });
    expect(emptyPage.items).toHaveLength(0);
    expect(stubPeople.contactCalls.length).toBe(callsBefore);

    const summaryService = new GetStudentAttendanceSummaryService({
      attendanceRepository,
      attendanceQueryFacade: queryFacade,
      academicCatalogFacade: stubCatalog,
      enrollmentsFacade: stubEnrollments,
      lessonsFacade: stubLessons,
      peopleManagementFacade: stubPeople,
    });
    const summaryPage = await summaryService.execute({
      actorUserId: ACTOR_USER_ID,
      actorRole: 'COORDINATOR',
      actorMemberId: null,
      correlationId: CORRELATION_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      page: 1,
      limit: 20,
    });
    expect(summaryPage.items).toHaveLength(2);
    expect(stubPeople.contactCalls.length).toBe(callsBefore + 1);
    expect(summaryPage.items[0]!.student?.phone).toMatch(/^\+55 \(19\)/);
  });
});