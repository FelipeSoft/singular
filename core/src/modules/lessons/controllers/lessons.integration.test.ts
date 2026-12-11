import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHttpTestHarness, type HttpTestHarness } from '../../../test-support/http-harness';

const ACTOR_USER_ID = '11111111-1111-4111-8111-111111111111';
const TEACHER_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_TEACHER_ID = '55555555-5555-4555-8555-555555555555';
const STUDENT_ID = '66666666-6666-4666-8666-666666666666';
const UNENROLLED_STUDENT_ID = '66666666-6666-4666-8666-666666666699';
const CLASSROOM_GROUP_ID = '77777777-7777-4777-8777-777777777777';
const SUBJECT_ID = '88888888-8888-4888-8888-888888888888';
const FILE_1 = '99999999-9999-4999-8999-999999999991';
const FILE_2 = '99999999-9999-4999-8999-999999999992';
const LESSONS_PATH = '/api/v1/lessons';

describe('Lessons HTTP integration (IT-LES-01 & flows)', () => {
  let harness: HttpTestHarness;

  beforeEach(async () => {
    harness = await createHttpTestHarness();
    harness.deps.peopleManagementFacade.seedTeacher({
      memberId: TEACHER_ID,
      userId: ACTOR_USER_ID,
      fullName: 'Professor Teste',
      status: 'ACTIVE',
      role: 'TEACHER',
    });
    harness.deps.academicCatalogFacade.setClassroomValidation({
      isValid: true,
      classroomStatus: 'ACTIVE',
      isTeacherAssigned: true,
      reasons: [],
    });
    harness.deps.enrollmentsFacade.seedActiveStudents(CLASSROOM_GROUP_ID, SUBJECT_ID, [
      STUDENT_ID,
    ]);
    harness.deps.enrollmentsFacade.seedActiveEnrollment({
      studentId: STUDENT_ID,
      classroomGroupId: CLASSROOM_GROUP_ID,
      enrollmentId: '77777777-7777-4777-8777-777777777799',
      subjectIds: [SUBJECT_ID],
    });
    harness.deps.fileUploadFacade.seedUpload({
      fileId: FILE_1,
      objectKey: `lessons/${FILE_1}/lista-exercicios.pdf`,
      originalFileName: 'lista-exercicios.pdf',
      contentType: 'application/pdf',
      sizeBytes: 482113,
      purpose: 'LESSON_MATERIAL',
      ownerUserId: ACTOR_USER_ID,
      status: 'PENDING',
    });
    harness.deps.fileUploadFacade.seedUpload({
      fileId: FILE_2,
      objectKey: `lessons/${FILE_2}/slides-aula.pptx`,
      originalFileName: 'slides-aula.pptx',
      contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      sizeBytes: 2310455,
      purpose: 'LESSON_MATERIAL',
      ownerUserId: ACTOR_USER_ID,
      status: 'PENDING',
    });
  });

  afterEach(async () => {
    await harness.close();
  });

  it('IT-LES-01: validates room boundaries (60 vs 61 chars), room updates/clearing, and material order & URLs', async () => {
    // 61 characters -> 400 VALIDATION_ERROR
    const tooLongRoomRes = await harness.app.inject({
      method: 'POST',
      url: LESSONS_PATH,
      headers: harness.buildHeaders({
        userId: ACTOR_USER_ID,
        role: 'TEACHER',
        memberId: TEACHER_ID,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa101',
      }),
      payload: {
        classroomGroupId: CLASSROOM_GROUP_ID,
        subjectId: SUBJECT_ID,
        memberId: TEACHER_ID,
        content: 'Sala longa demais',
        scheduledFor: '2026-05-05',
        startTime: '08:00',
        endTime: '09:40',
        lessonDurationMinutes: 100,
        room: 'A'.repeat(61),
      },
    });
    expect(tooLongRoomRes.statusCode).toBe(400);

    // 60 characters -> 201 Created
    const room60 = 'B'.repeat(60);
    const createRes = await harness.app.inject({
      method: 'POST',
      url: LESSONS_PATH,
      headers: harness.buildHeaders({
        userId: ACTOR_USER_ID,
        role: 'TEACHER',
        memberId: TEACHER_ID,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa102',
      }),
      payload: {
        classroomGroupId: CLASSROOM_GROUP_ID,
        subjectId: SUBJECT_ID,
        memberId: TEACHER_ID,
        content: 'Aula com sala de 60 caracteres',
        scheduledFor: '2026-05-05',
        startTime: '08:00',
        endTime: '09:40',
        lessonDurationMinutes: 100,
        room: room60,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.room).toBe(room60);
    const lessonId: string = created.lessonId;

    // Attach two materials in order FILE_1 then FILE_2
    await harness.app.inject({
      method: 'POST',
      url: `${LESSONS_PATH}/${lessonId}/materials`,
      headers: harness.buildHeaders({
        userId: ACTOR_USER_ID,
        role: 'TEACHER',
        memberId: TEACHER_ID,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa103',
      }),
      payload: { fileId: FILE_1 },
    });
    await harness.app.inject({
      method: 'POST',
      url: `${LESSONS_PATH}/${lessonId}/materials`,
      headers: harness.buildHeaders({
        userId: ACTOR_USER_ID,
        role: 'TEACHER',
        memberId: TEACHER_ID,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa104',
      }),
      payload: { fileId: FILE_2 },
    });

    // Enrolled student sees materials in exact attachment order
    const studentDetailsRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}/${lessonId}`,
      headers: harness.buildHeaders({
        role: 'STUDENT',
        memberId: STUDENT_ID,
      }),
    });
    expect(studentDetailsRes.statusCode).toBe(200);
    const studentDetails = studentDetailsRes.json();
    expect(studentDetails.materials).toHaveLength(2);
    expect(studentDetails.materials[0].fileId).toBe(FILE_1);
    expect(studentDetails.materials[0].fileName).toBe('lista-exercicios.pdf');
    expect(studentDetails.materials[1].fileId).toBe(FILE_2);
    expect(studentDetails.materials[1].fileName).toBe('slides-aula.pptx');
    expect(typeof studentDetails.materials[0].downloadUrl).toBe('string');
    expect(studentDetails.materials[0].expiresAt).toBeTruthy();

    // Unenrolled student and other teacher are forbidden (403)
    const unenrolledRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}/${lessonId}`,
      headers: harness.buildHeaders({
        role: 'STUDENT',
        memberId: UNENROLLED_STUDENT_ID,
      }),
    });
    expect(unenrolledRes.statusCode).toBe(403);

    const otherTeacherRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}/${lessonId}`,
      headers: harness.buildHeaders({
        role: 'TEACHER',
        memberId: OTHER_TEACHER_ID,
      }),
    });
    expect(otherTeacherRes.statusCode).toBe(403);

    // Clear room with null on SCHEDULED lesson
    const clearRoomRes = await harness.app.inject({
      method: 'PATCH',
      url: `${LESSONS_PATH}/${lessonId}`,
      headers: harness.buildHeaders({
        userId: ACTOR_USER_ID,
        role: 'TEACHER',
        memberId: TEACHER_ID,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa105',
      }),
      payload: { room: null },
    });
    expect(clearRoomRes.statusCode).toBe(200);
    expect(clearRoomRes.json().room).toBeNull();

    // Non-existent lesson returns 404
    const missingRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}/00000000-0000-4000-8000-000000000000`,
      headers: harness.buildHeaders({
        role: 'COORDINATOR',
        memberId: null,
      }),
    });
    expect(missingRes.statusCode).toBe(404);
  });

  it('IT-LES-02: lists lesson statuses with academic labels and scope checks', async () => {
    const unauthenticated = await harness.app.inject({ method: 'GET', url: LESSONS_PATH });
    expect(unauthenticated.statusCode).toBe(401);

    harness.deps.academicCatalogFacade.seedLessonDisplayLabel({
      classroomGroupId: CLASSROOM_GROUP_ID,
      subjectId: SUBJECT_ID,
      courseName: 'Engenharia',
      subjectName: 'Algoritmos',
      academicTerm: '2026.1',
      sortKey: 1,
    });

    const createRes = await harness.app.inject({
      method: 'POST',
      url: LESSONS_PATH,
      headers: harness.buildHeaders({
        userId: ACTOR_USER_ID,
        role: 'TEACHER',
        memberId: TEACHER_ID,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa106',
      }),
      payload: {
        classroomGroupId: CLASSROOM_GROUP_ID,
        subjectId: SUBJECT_ID,
        memberId: TEACHER_ID,
        content: 'Estruturas de repetição',
        scheduledFor: '2020-05-05',
        startTime: '08:00',
        endTime: '09:40',
        lessonDurationMinutes: 100,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const lessonId = createRes.json().lessonId as string;

    const scheduledRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}?status=SCHEDULED&page=1&limit=10`,
      headers: harness.buildHeaders({ role: 'TEACHER', memberId: TEACHER_ID }),
    });
    expect(scheduledRes.statusCode).toBe(200);
    expect(scheduledRes.json().data).toEqual([
      expect.objectContaining({
        lessonId,
        status: 'SCHEDULED',
        courseName: 'Engenharia',
        subjectName: 'Algoritmos',
        academicTerm: '2026.1',
        sortKey: 1,
      }),
    ]);

    const otherTeacherRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}?memberId=${OTHER_TEACHER_ID}`,
      headers: harness.buildHeaders({ role: 'TEACHER', memberId: TEACHER_ID }),
    });
    expect(otherTeacherRes.statusCode).toBe(403);

    const studentRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}?classroomGroupId=${CLASSROOM_GROUP_ID}&subjectId=${SUBJECT_ID}`,
      headers: harness.buildHeaders({ role: 'STUDENT', memberId: STUDENT_ID }),
    });
    expect(studentRes.statusCode).toBe(200);
    expect(studentRes.json().data[0].lessonId).toBe(lessonId);

    const unenrolledStudentRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}?classroomGroupId=${CLASSROOM_GROUP_ID}&subjectId=${SUBJECT_ID}`,
      headers: harness.buildHeaders({ role: 'STUDENT', memberId: UNENROLLED_STUDENT_ID }),
    });
    expect(unenrolledStudentRes.statusCode).toBe(403);

    const taughtRes = await harness.app.inject({
      method: 'POST',
      url: `${LESSONS_PATH}/${lessonId}/teach`,
      headers: harness.buildHeaders({
        userId: ACTOR_USER_ID,
        role: 'TEACHER',
        memberId: TEACHER_ID,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa107',
      }),
      payload: { content: 'Estruturas de repetição ministradas' },
    });
    expect(taughtRes.statusCode).toBe(200);

    const taughtListRes = await harness.app.inject({
      method: 'GET',
      url: `${LESSONS_PATH}?status=TAUGHT`,
      headers: harness.buildHeaders({ role: 'TEACHER', memberId: TEACHER_ID }),
    });
    expect(taughtListRes.statusCode).toBe(200);
    expect(taughtListRes.json().data).toEqual([
      expect.objectContaining({ lessonId, status: 'TAUGHT' }),
    ]);
  });
});