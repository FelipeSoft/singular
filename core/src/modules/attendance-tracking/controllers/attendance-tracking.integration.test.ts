import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import Fastify, { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAuthenticator } from '../../../shared/http/auth.js';
import { installProblemHandlers } from '../../../shared/http/error-handler.js';
import { StubAcademicCatalogFacade } from '../../../test-support/stub-academic-catalog-facade.js';
import { StubEnrollmentsFacade } from '../../../test-support/stub-enrollments-facade.js';
import { StubLessonsFacade } from '../../../test-support/stub-lessons-facade.js';
import { StubPeopleManagementFacade } from '../../../test-support/stub-people-management-facade.js';
import { createTestDatabase, TestDatabase } from '../../../test-support/test-database.js';
import { AttendanceQueryFacade } from '../facades/attendance-query-facade.js';
import { AttendanceTrackingFacade } from '../facades/attendance-tracking-facade.js';
import { DrizzleAbsenceJustificationRepository } from '../models/repositories/drizzle-absence-justification-repository.js';
import { DrizzleAttendanceRepository } from '../models/repositories/drizzle-attendance-repository.js';
import {
  absenceJustifications,
  attendanceEvents,
  attendances,
} from '../models/repositories/schema.js';
import {
  ApproveAbsenceJustificationService,
  GetAbsenceJustificationFileService,
  FileUploadConsumerContract,
  GetStudentAttendanceSummaryService,
  ListAbsenceJustificationsService,
  RecordAttendanceService,
  RejectAbsenceJustificationService,
  RequestAbsenceJustificationService,
  UpdateAttendanceService,
} from '../models/services/index.js';
import { createAttendanceTrackingController } from './attendance-tracking.controller.js';

const TEACHER_USER_ID = '0195a1b2-c3d4-7000-8000-000000000101';
const TEACHER_MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000201';
const OTHER_TEACHER_MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000202';
const STAFF_USER_ID = '0195a1b2-c3d4-7000-8000-000000000102';
const STAFF_MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000203';
const COORD_USER_ID = '0195a1b2-c3d4-7000-8000-000000000103';
const COORD_MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000204';
const STUDENT_1_USER_ID = '0195a1b2-c3d4-7000-8000-000000000104';
const STUDENT_1_MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000001';
const STUDENT_2_USER_ID = '0195a1b2-c3d4-7000-8000-000000000105';
const STUDENT_2_MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000002';

const LESSON_ID = '0195a1b2-c3d4-7000-8000-000000000300';
const CLASSROOM_GROUP_ID = '0195a1b2-c3d4-7000-8000-000000000400';
const SUBJECT_ID = '0195a1b2-c3d4-7000-8000-000000000500';
const ENROLLMENT_1_ID = '0195a1b2-c3d4-7000-8000-000000000601';
const ENROLLMENT_2_ID = '0195a1b2-c3d4-7000-8000-000000000602';
const VALID_FILE_ID = '0195a1b2-c3d4-7000-8000-000000000950';

const COOKIE_NAME = 'singular_session';

describe('Attendance Tracking HTTP Integration (IT-ATT-01 & Endpoints 1..7)', () => {
  let testDb: TestDatabase;
  let app: FastifyInstance;
  let attendanceRepository: DrizzleAttendanceRepository;
  let justificationRepository: DrizzleAbsenceJustificationRepository;
  let trackingFacade: AttendanceTrackingFacade;
  let stubLessons: StubLessonsFacade;
  let stubEnrollments: StubEnrollmentsFacade;
  let stubCatalog: StubAcademicCatalogFacade;
  let stubPeople: StubPeopleManagementFacade;
  let consumedFileIds: Set<string>;
  let availableFileIds: Set<string>;
  let currentNow: Date;

  function authHeaders(
    actor: {
      userId: string;
      memberId: string | null;
      role: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
    },
    idempotencyKey?: string,
  ) {
    const payload = Buffer.from(JSON.stringify(actor)).toString('base64url');
    return {
      cookie: `${COOKIE_NAME}=${payload}`,
      ...(idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {}),
    };
  }

  beforeAll(async () => {
    testDb = await createTestDatabase();
    attendanceRepository = new DrizzleAttendanceRepository(testDb.db);
    justificationRepository = new DrizzleAbsenceJustificationRepository(testDb.db);
    trackingFacade = new AttendanceTrackingFacade(attendanceRepository);
    const queryFacade = new AttendanceQueryFacade(attendanceRepository, justificationRepository);

    stubLessons = new StubLessonsFacade();
    stubEnrollments = new StubEnrollmentsFacade();
    stubCatalog = new StubAcademicCatalogFacade();
    stubPeople = new StubPeopleManagementFacade();
    consumedFileIds = new Set();
    availableFileIds = new Set();
    currentNow = new Date('2026-12-05T12:00:00.000Z');

    stubPeople
      .seedMember({
        memberId: STUDENT_1_MEMBER_ID,
        userId: STUDENT_1_USER_ID,
        fullName: 'Ana Beatriz Souza',
        email: 'ana.souza@email.com',
        phone: '5519999998888',
        status: 'ACTIVE',
        role: 'STUDENT',
      })
      .seedMember({
        memberId: STUDENT_2_MEMBER_ID,
        userId: STUDENT_2_USER_ID,
        fullName: 'Bruno Carlos Lima',
        email: 'bruno.lima@email.com',
        phone: '551933334444',
        status: 'ACTIVE',
        role: 'STUDENT',
      });

    const stubFileUpload: FileUploadConsumerContract = {
      async consumeUpload(input) {
        if (!availableFileIds.has(input.fileId)) {
          const { HttpProblemError } = await import('../../../shared/http/problem.js');
          throw new HttpProblemError(
            404,
            'FILE_UPLOAD_NOT_FOUND',
            'File upload not found',
            `File upload '${input.fileId}' was not found.`,
          );
        }
        consumedFileIds.add(input.fileId);
      },
    };

    app = Fastify({
      genReqId: () => randomUUID(),
    });
    await app.register(cookie);
    app.addHook('onRequest', async (request) => {
      const header = request.headers['x-correlation-id'];
      request.correlationId =
        typeof header === 'string' && header.length > 0 ? header : String(request.id);
    });
    app.addHook('onError', async (_request, _reply, error) => {
      console.error('FASTIFY_INTERNAL_ERROR:', error);
    });
    installProblemHandlers(app);
    const authenticate = createAuthenticator(
      {
        verify: async (token) => {
          const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
          return {
            userId: parsed.userId,
            memberId: parsed.memberId,
            role: parsed.role,
            expiresAt: new Date('2099-01-01T00:00:00.000Z'),
          };
        },
      },
      COOKIE_NAME,
    );

    await app.register(
      createAttendanceTrackingController({
        authenticate,
        recordAttendanceService: new RecordAttendanceService({
          attendanceRepository,
          lessonsFacade: stubLessons,
          enrollmentsFacade: stubEnrollments,
        }),
        updateAttendanceService: new UpdateAttendanceService({
          attendanceRepository,
          lessonsFacade: stubLessons,
          attendanceQueryFacade: queryFacade,
        }),
        requestAbsenceJustificationService: new RequestAbsenceJustificationService({
          attendanceRepository,
          absenceJustificationRepository: justificationRepository,
          attendanceQueryFacade: queryFacade,
          lessonsFacade: stubLessons,
          fileUploadFacade: stubFileUpload,
        }),
        getAbsenceJustificationFileService: new GetAbsenceJustificationFileService({
          absenceJustificationRepository: justificationRepository,
          attendanceRepository,
          fileLookup: {
            async findAttachedFiles({ fileIds }) {
              return {
                files: fileIds
                  .filter((id) => consumedFileIds.has(id))
                  .map((fileId) => ({
                    fileId,
                    objectKey: `files/${fileId}`,
                    originalFileName: 'atestado.pdf',
                    contentType: 'application/pdf',
                    sizeBytes: 1024,
                  })),
              };
            },
          },
          objectStorage: {
            async createDownloadUrl({ objectKey }) {
              return { url: `https://storage.local/${objectKey}`, expiresAt: new Date(Date.now() + 300_000) };
            },
          },
        }),
        approveAbsenceJustificationService: new ApproveAbsenceJustificationService({
          attendanceRepository,
          absenceJustificationRepository: justificationRepository,
          attendanceQueryFacade: queryFacade,
          lessonsFacade: stubLessons,
        }),
        rejectAbsenceJustificationService: new RejectAbsenceJustificationService({
          attendanceRepository,
          absenceJustificationRepository: justificationRepository,
          attendanceQueryFacade: queryFacade,
          lessonsFacade: stubLessons,
        }),
        getStudentAttendanceSummaryService: new GetStudentAttendanceSummaryService({
          attendanceRepository,
          attendanceQueryFacade: queryFacade,
          academicCatalogFacade: stubCatalog,
          enrollmentsFacade: stubEnrollments,
          lessonsFacade: stubLessons,
          peopleManagementFacade: stubPeople,
        }),
        listAbsenceJustificationsService: new ListAbsenceJustificationsService({
          attendanceQueryFacade: queryFacade,
          peopleManagementFacade: stubPeople,
        }),
        now: () => currentNow,
      }),
    );

    await app.ready();
  });

  beforeEach(async () => {
    await testDb.db.delete(attendanceEvents);
    await testDb.db.delete(absenceJustifications);
    await testDb.db.delete(attendances);

    stubLessons.clear();
    stubEnrollments.clear();
    stubCatalog.clear();
    consumedFileIds.clear();
    availableFileIds.clear();
    currentNow = new Date('2026-12-05T12:00:00.000Z');

    stubLessons.seedLesson({
      lessonId: LESSON_ID,
      status: 'TAUGHT',
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      teacherId: TEACHER_MEMBER_ID,
      scheduledFor: new Date('2026-12-05T10:00:00.000Z'),
    });

    stubEnrollments.seedEnrollment({
      enrollmentId: ENROLLMENT_1_ID,
      studentId: STUDENT_1_MEMBER_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectIds: [SUBJECT_ID],
      status: 'ACTIVE',
    });

    stubEnrollments.seedEnrollment({
      enrollmentId: ENROLLMENT_2_ID,
      studentId: STUDENT_2_MEMBER_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectIds: [SUBJECT_ID],
      status: 'ACTIVE',
    });

    stubCatalog.seedTeacherScope({
      teacherId: TEACHER_MEMBER_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
    });

    availableFileIds.add(VALID_FILE_ID);

    await trackingFacade.initializeLessonAttendance({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440999',
      lessonId: LESSON_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      activeStudentIds: [STUDENT_1_MEMBER_ID, STUDENT_2_MEMBER_ID],
      correlationId: '550e8400-e29b-41d4-a716-446655440888',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('deve executar o ciclo completo: chamada -> retificação -> justificativa -> aprovação/indeferimento -> listagens paginadas', async () => {
    // 1. Docente não titular é bloqueado com 403
    const forbiddenRecord = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${LESSON_ID}/attendances`,
      headers: authHeaders(
        {
          userId: '0195a1b2-c3d4-7000-8000-000000000199',
          memberId: OTHER_TEACHER_MEMBER_ID,
          role: 'TEACHER',
        },
        '550e8400-e29b-41d4-a716-446655440100',
      ),
      payload: {
        records: [{ memberId: STUDENT_1_MEMBER_ID, status: 'PRESENT' }],
      },
    });
    expect(forbiddenRecord.statusCode).toBe(403);

    // 2. Docente titular registra chamada (204)
    const recordRes = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${LESSON_ID}/attendances`,
      headers: authHeaders(
        { userId: TEACHER_USER_ID, memberId: TEACHER_MEMBER_ID, role: 'TEACHER' },
        '550e8400-e29b-41d4-a716-446655440101',
      ),
      payload: {
        records: [
          { memberId: STUDENT_1_MEMBER_ID, status: 'ABSENT' },
          { memberId: STUDENT_2_MEMBER_ID, status: 'PRESENT' },
        ],
      },
    });
    expect(recordRes.statusCode).toBe(204);

    // Replay idempotente devolve 204 sem duplicar eventos
    const recordReplayRes = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${LESSON_ID}/attendances`,
      headers: authHeaders(
        { userId: TEACHER_USER_ID, memberId: TEACHER_MEMBER_ID, role: 'TEACHER' },
        '550e8400-e29b-41d4-a716-446655440101',
      ),
      payload: {
        records: [
          { memberId: STUDENT_1_MEMBER_ID, status: 'ABSENT' },
          { memberId: STUDENT_2_MEMBER_ID, status: 'PRESENT' },
        ],
      },
    });
    expect(recordReplayRes.statusCode).toBe(204);

    // 3. Aluno 1 consulta suas frequências (GET /api/v1/attendances)
    const student1List = await app.inject({
      method: 'GET',
      url: '/api/v1/attendances',
      headers: authHeaders({
        userId: STUDENT_1_USER_ID,
        memberId: STUDENT_1_MEMBER_ID,
        role: 'STUDENT',
      }),
    });
    expect(student1List.statusCode).toBe(200);
    const listBody = student1List.json();
    expect(listBody.data).toHaveLength(1);
    expect(listBody.data[0].status).toBe('ABSENT');
    expect(listBody.data[0].student.fullName).toBe('Ana Beatriz Souza');
    expect(listBody.summary.attendancePercentage).toBe(0);
    expect(listBody.summary.lowAttendanceRisk).toBe(true);

    const attendance1Id = listBody.data[0].attendanceId as string;

    // Aluno 1 tenta ver frequências do Aluno 2 -> 403 FORBIDDEN
    const forbiddenStudentQuery = await app.inject({
      method: 'GET',
      url: `/api/v1/attendances?memberId=${STUDENT_2_MEMBER_ID}`,
      headers: authHeaders({
        userId: STUDENT_1_USER_ID,
        memberId: STUDENT_1_MEMBER_ID,
        role: 'STUDENT',
      }),
    });
    expect(forbiddenStudentQuery.statusCode).toBe(403);

    // 4. Aluno 1 abre justificativa de falta com atestado válido -> 201 Created
    const justifyRes = await app.inject({
      method: 'POST',
      url: `/api/v1/attendances/${attendance1Id}/justifications`,
      headers: authHeaders(
        { userId: STUDENT_1_USER_ID, memberId: STUDENT_1_MEMBER_ID, role: 'STUDENT' },
        '550e8400-e29b-41d4-a716-446655440102',
      ),
      payload: {
        reason: 'Consulta médica odontológica de urgência.',
        fileId: VALID_FILE_ID,
      },
    });
    expect(justifyRes.statusCode).toBe(201);
    const createdJust = justifyRes.json();
    expect(createdJust.status).toBe('PENDING');
    expect(consumedFileIds.has(VALID_FILE_ID)).toBe(true);

    // 4b. Comprovante: secretaria e o próprio aluno abrem; outro aluno e professor não
    const fileUrl = `/api/v1/absence-justifications/${createdJust.absenceJustificationId}/file`;
    const staffFile = await app.inject({
      method: 'GET',
      url: fileUrl,
      headers: authHeaders({ userId: STAFF_USER_ID, memberId: STAFF_MEMBER_ID, role: 'ADMINISTRATIVE_STAFF' }),
    });
    expect(staffFile.statusCode).toBe(200);
    expect(staffFile.json()).toMatchObject({
      fileId: VALID_FILE_ID,
      originalFileName: 'atestado.pdf',
      url: `https://storage.local/files/${VALID_FILE_ID}`,
    });
    const ownFile = await app.inject({
      method: 'GET',
      url: fileUrl,
      headers: authHeaders({ userId: STUDENT_1_USER_ID, memberId: STUDENT_1_MEMBER_ID, role: 'STUDENT' }),
    });
    expect(ownFile.statusCode).toBe(200);
    const otherStudentFile = await app.inject({
      method: 'GET',
      url: fileUrl,
      headers: authHeaders({ userId: STUDENT_2_USER_ID, memberId: STUDENT_2_MEMBER_ID, role: 'STUDENT' }),
    });
    expect(otherStudentFile.statusCode).toBe(403);
    const teacherFile = await app.inject({
      method: 'GET',
      url: fileUrl,
      headers: authHeaders({ userId: TEACHER_USER_ID, memberId: TEACHER_MEMBER_ID, role: 'TEACHER' }),
    });
    expect(teacherFile.statusCode).toBe(403);

    // 5. Tentativa de retificar frequência com justificativa PENDING -> 409
    const blockedRectify = await app.inject({
      method: 'PATCH',
      url: `/api/v1/attendances/${attendance1Id}`,
      headers: authHeaders(
        { userId: TEACHER_USER_ID, memberId: TEACHER_MEMBER_ID, role: 'TEACHER' },
        '550e8400-e29b-41d4-a716-446655440103',
      ),
      payload: {
        status: 'PRESENT',
        reason: 'Tentativa durante análise.',
      },
    });
    expect(blockedRectify.statusCode).toBe(409);
    expect(blockedRectify.json().code).toBe('ATTENDANCE_PENDING_JUSTIFICATION_EXISTS');

    // 6. IT-ATT-01: Listagem paginada de justificativas (GET /api/v1/absence-justifications)
    const teacherJustList = await app.inject({
      method: 'GET',
      url: '/api/v1/absence-justifications',
      headers: authHeaders({
        userId: TEACHER_USER_ID,
        memberId: TEACHER_MEMBER_ID,
        role: 'TEACHER',
      }),
    });
    expect(teacherJustList.statusCode).toBe(403);

    const invalidLimit = await app.inject({
      method: 'GET',
      url: '/api/v1/absence-justifications?limit=101',
      headers: authHeaders({
        userId: STAFF_USER_ID,
        memberId: STAFF_MEMBER_ID,
        role: 'ADMINISTRATIVE_STAFF',
      }),
    });
    expect(invalidLimit.statusCode).toBe(400);

    const staffPendingList = await app.inject({
      method: 'GET',
      url: '/api/v1/absence-justifications?status=PENDING&limit=1',
      headers: authHeaders({
        userId: STAFF_USER_ID,
        memberId: STAFF_MEMBER_ID,
        role: 'ADMINISTRATIVE_STAFF',
      }),
    });
    expect(staffPendingList.statusCode).toBe(200);
    expect(staffPendingList.json().meta.total).toBe(1);
    expect(staffPendingList.json().data[0].student.fullName).toBe('Ana Beatriz Souza');

    // 7. Secretaria aprova justificativa -> 204 e frequência passa a EXCUSED_ABSENCE (100%)
    const approveRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/absence-justifications/${createdJust.absenceJustificationId}/approve`,
      headers: authHeaders(
        { userId: STAFF_USER_ID, memberId: STAFF_MEMBER_ID, role: 'ADMINISTRATIVE_STAFF' },
        '550e8400-e29b-41d4-a716-446655440104',
      ),
      payload: {
        response: 'Atestado conferido pela secretaria.',
      },
    });
    expect(approveRes.statusCode).toBe(204);

    // Segunda aprovação na mesma justificativa -> 409 ABSENCE_JUSTIFICATION_ALREADY_DECIDED
    const secondApprove = await app.inject({
      method: 'PATCH',
      url: `/api/v1/absence-justifications/${createdJust.absenceJustificationId}/approve`,
      headers: authHeaders(
        { userId: COORD_USER_ID, memberId: COORD_MEMBER_ID, role: 'COORDINATOR' },
        '550e8400-e29b-41d4-a716-446655440105',
      ),
      payload: {
        response: 'Duplicada',
      },
    });
    expect(secondApprove.statusCode).toBe(409);
    expect(secondApprove.json().code).toBe('ABSENCE_JUSTIFICATION_ALREADY_DECIDED');

    // Consulta final confirma EXCUSED_ABSENCE e 100% de presença
    const afterApprovalSummary = await app.inject({
      method: 'GET',
      url: '/api/v1/attendances',
      headers: authHeaders({
        userId: STUDENT_1_USER_ID,
        memberId: STUDENT_1_MEMBER_ID,
        role: 'STUDENT',
      }),
    });
    expect(afterApprovalSummary.statusCode).toBe(200);
    expect(afterApprovalSummary.json().data[0].status).toBe('EXCUSED_ABSENCE');
    expect(afterApprovalSummary.json().summary.attendancePercentage).toBe(100);
    expect(afterApprovalSummary.json().summary.lowAttendanceRisk).toBe(false);
  });
});