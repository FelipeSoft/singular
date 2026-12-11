import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHttpHarness, type HttpHarness } from '../../../test-support/http-harness';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { enrollmentEvents, enrollments } from '../models/repositories/schema';

let database: TestDatabase;
let harness: HttpHarness;
const prefix = '/api/v1/enrollments';
const studentId = uuidv7();
const otherStudentId = uuidv7();
const staffId = uuidv7();
let staff: string;
let student: string;
let teacher: string;
let coordinator: string;
let otherStudent: string;
let unlinkedStaff: string;
let studentUserId: string;

const contact = { email: 'aluna@example.test', phoneCountryCode: '55', phoneAreaCode: '19', phoneNumber: '999998888' };

beforeAll(async () => {
  database = await createTestDatabase();
  harness = await createHttpHarness(database);
  const accounts = await Promise.all([
    harness.seedUser('staff-enr@example.test', 'ADMINISTRATIVE_STAFF'),
    harness.seedUser('student-enr@example.test', 'STUDENT'),
    harness.seedUser('teacher-enr@example.test', 'TEACHER'),
    harness.seedUser('coordinator-enr@example.test', 'COORDINATOR'),
    harness.seedUser('student-other-enr@example.test', 'STUDENT'),
    harness.seedUser('staff-unlinked-enr@example.test', 'ADMINISTRATIVE_STAFF'),
  ]);
  const [staffUser, studentUser, teacherUser, coordinatorUser, otherUser, unlinkedUser] = accounts as [
    typeof accounts[number], typeof accounts[number], typeof accounts[number], typeof accounts[number], typeof accounts[number], typeof accounts[number],
  ];
  studentUserId = studentUser.userId;
  harness.people
    .seedMember({ memberId: staffId, userId: staffUser.userId, role: 'ADMINISTRATIVE_STAFF', fullName: 'Secretaria', status: 'ACTIVE' })
    .seedMember({ memberId: studentId, userId: studentUser.userId, role: 'STUDENT', fullName: 'Aluna Titular', status: 'ACTIVE' }, contact)
    .seedMember({ memberId: otherStudentId, userId: otherUser.userId, role: 'STUDENT', fullName: 'Outro Aluno', status: 'ACTIVE' });
  [staff, student, teacher, coordinator, otherStudent, unlinkedStaff] = await Promise.all([
    harness.login(staffUser.email), harness.login(studentUser.email), harness.login(teacherUser.email), harness.login(coordinatorUser.email),
    harness.login(otherUser.email), harness.login(unlinkedUser.email),
  ]);
});
afterAll(async () => {
  await harness?.close();
  await database?.dispose();
});

function classroom(capacity = 4) {
  const courseId = uuidv7();
  const classroomGroupId = uuidv7();
  const first = uuidv7();
  const second = uuidv7();
  const third = uuidv7();
  const conflict = uuidv7();
  const prerequisite = uuidv7();
  const offerings = {
    [first]: { scheduleSlot: '1' }, [second]: { scheduleSlot: '2' },
    [third]: { scheduleSlot: '3', prerequisiteIds: [prerequisite] },
    [conflict]: { scheduleSlot: '1' },
  };
  harness.academicCatalog.seedCourse(courseId).seedClassroom({
    courseId, classroomGroupId, status: 'OPEN', version: 1, maxCapacity: capacity, enrolledCount: 0, offerings,
  });
  return { courseId, classroomGroupId, first, second, third, conflict, prerequisite,
    payload: { studentId, courseId, classroomGroupId, subjectIds: [first], sortKey: 1 } };
}

async function create(payload: ReturnType<typeof classroom>['payload'], key = randomUUID()) {
  return harness.call({ method: 'POST', url: prefix, cookie: staff, payload, key });
}

async function createPending(payload: ReturnType<typeof classroom>['payload']): Promise<string> {
  const response = await create(payload);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{ enrollmentId: string }>().enrollmentId;
}

async function action(enrollmentId: string, path: string, cookie: string, payload?: object, key: string = randomUUID()) {
  return harness.call({ method: 'PATCH', url: `${prefix}/${enrollmentId}/${path}`, cookie, key, ...(payload ? { payload } : {}) });
}

async function requestLock(enrollmentId: string, cookie = student, key: string = randomUUID(), reason = 'Pausa acadêmica') {
  return harness.call({ method: 'POST', url: `${prefix}/${enrollmentId}/lock-request`, cookie, key, payload: { reason } });
}

async function active(payload: ReturnType<typeof classroom>['payload']) {
  const enrollmentId = await createPending(payload);
  const response = await action(enrollmentId, 'activate', staff);
  expect(response.statusCode, response.body).toBe(204);
  return enrollmentId;
}

const audit = (key: string) => database.db.select().from(enrollmentEvents).where(eq(enrollmentEvents.idempotencyKey, key));
const state = async (id: string) => (await database.db.select().from(enrollments).where(eq(enrollments.enrollmentId, id)))[0];

describe('HTTP de matrículas', () => {
  it('IT-SEC-01 e IT-IDEMP-03 exigem sessão, perfil e UUIDv4 para escritas', async () => {
    const { payload } = classroom();
    expect((await harness.call({ method: 'POST', url: prefix, payload })).statusCode).toBe(401);
    expect((await harness.call({ method: 'POST', url: prefix, cookie: student, payload })).statusCode).toBe(403);
    for (const key of [null, uuidv7()]) {
      const denied = await harness.call({ method: 'POST', url: prefix, cookie: staff, payload, key });
      expect(denied.statusCode).toBe(400);
      expect(denied.json()).toMatchObject({ code: 'VALIDATION_ERROR', validation: expect.any(Array) });
    }
    expect((await action(uuidv7(), 'cancel', staff, { reason: 'Desistência' })).statusCode).toBe(403);
    expect((await action(uuidv7(), 'lock', student, { reason: 'Pausa' })).statusCode).toBe(403);
    const malformed = await action(randomUUID(), 'activate', staff);
    expect(malformed.statusCode).toBe(400);
  });

  it('IT-IDEMP-01, IT-IDEMP-02, IT-IDEMP-04 e CONC-03 preservam a primeira criação e reservam só na ativação', async () => {
    const { payload, classroomGroupId } = classroom();
    const createKey = randomUUID();
    const responses = await Promise.all(Array.from({ length: 5 }, () => create(payload, createKey)));
    expect(responses.map((response) => response.statusCode)).toEqual([201, 201, 201, 201, 201]);
    const original = responses[0]!.json<{ enrollmentId: string; status: string }>();
    expect(original.status).toBe('PENDING');
    expect(responses.map((response) => response.json())).toEqual(Array.from({ length: 5 }, () => original));
    expect(await audit(createKey)).toHaveLength(1);
    expect(harness.academicCatalog.classroom(classroomGroupId)?.enrolledCount).toBe(0);

    const sameTerm = await create(payload);
    expect(sameTerm.statusCode).toBe(409);
    expect(sameTerm.json().code).toBe('ENROLLMENT_DUPLICATE_IN_TERM');
    const differentRoom = classroom();
    expect((await create(differentRoom.payload)).statusCode).toBe(201);
    const crossTarget = await create(differentRoom.payload, createKey);
    expect(crossTarget.statusCode).toBe(422);
    expect(crossTarget.json().code).toBe('ENROLLMENT_IDEMPOTENCY_KEY_CONFLICT');

    const activationKey = randomUUID();
    expect((await action(original.enrollmentId, 'activate', staff, undefined, activationKey)).statusCode).toBe(204);
    expect((await action(original.enrollmentId, 'activate', staff, undefined, activationKey)).statusCode).toBe(204);
    expect((await create(payload, createKey)).json()).toEqual(original);
    expect((await action(original.enrollmentId, 'lock', staff, undefined, activationKey)).json().code).toBe('ENROLLMENT_IDEMPOTENCY_KEY_CONFLICT');
    expect((await action(original.enrollmentId, 'reactivate', staff, undefined, activationKey)).statusCode).toBe(422);
    expect(await audit(activationKey)).toEqual([expect.objectContaining({ commandType: 'activate', actorId: staffId, correlationId: expect.any(String) })]);
    expect(harness.academicCatalog.classroom(classroomGroupId)).toMatchObject({ enrolledCount: 1, version: 2 });
  });

  it('IT-FAC-06, IT-FAC-08 e E2E-02 validam aluno, oferta, conflito de horário e pré-requisito', async () => {
    const room = classroom();
    const missing = await create({ ...room.payload, studentId: uuidv7() });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe('ENROLLMENT_RESOURCE_NOT_FOUND');

    const inactiveId = uuidv7();
    const teacherId = uuidv7();
    harness.people.seedMember({ memberId: inactiveId, userId: null, fullName: 'Inativo', role: 'STUDENT', status: 'INACTIVE' });
    harness.people.seedMember({ memberId: teacherId, userId: null, fullName: 'Docente', role: 'TEACHER', status: 'ACTIVE' });
    for (const studentId of [inactiveId, teacherId]) {
      const denied = await create({ ...room.payload, studentId });
      expect(denied.statusCode).toBe(422);
      expect(denied.json().code).toBe('ENROLLMENT_STUDENT_NOT_ELIGIBLE');
    }
    for (const subjectIds of [[room.first, room.conflict], [room.third], [uuidv7()]]) {
      const key = randomUUID();
      const denied = await create({ ...room.payload, subjectIds }, key);
      expect(denied.statusCode).toBe(422);
      expect(denied.json().code).toBe('ENROLLMENT_SUBJECTS_VALIDATION_FAILED');
      expect(await audit(key)).toHaveLength(0);
    }
    harness.academicCatalog.seedCourse(room.courseId, 'INACTIVE');
    expect((await create(room.payload)).json().code).toBe('ENROLLMENT_CLASSROOM_OR_COURSE_UNAVAILABLE');
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 0, version: 1 });
  });

  it('IT-FAC-01 e CONC-01 mantêm a capacidade sob disputa da última vaga', async () => {
    const room = classroom(1);
    const ids = await Promise.all(Array.from({ length: 10 }, (_, index) => {
      const memberId = uuidv7();
      harness.people.seedMember({ memberId, status: 'ACTIVE', userId: null, fullName: `Aluno ${index}`, role: 'STUDENT' });
      return createPending({ ...room.payload, studentId: memberId });
    }));
    const outcomes = await Promise.all(ids.map((id) => action(id, 'activate', staff)));
    expect(outcomes.filter(({ statusCode }) => statusCode === 204)).toHaveLength(1);
    expect(outcomes.filter(({ statusCode }) => statusCode === 409 || statusCode === 422)).toHaveLength(9);
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 1, version: 2 });
    const rows = await database.db.select().from(enrollments).where(eq(enrollments.classroomGroupId, room.classroomGroupId));
    expect(rows.filter((row) => row.status === 'PENDING')).toHaveLength(9);
  });

  it('IT-FAC-02, IT-ENR-01 e E2E-03 gravam a aprovação e o trancamento, com rollback e replay no estado atual', async () => {
    const room = classroom(1);
    const id = await active(room.payload);
    const key = randomUUID();
    expect((await requestLock(id, otherStudent)).statusCode).toBe(403);
    expect((await requestLock(id, teacher)).statusCode).toBe(403);
    expect((await requestLock(uuidv7())).statusCode).toBe(404);
    expect((await requestLock(id, student, randomUUID(), '  ')).statusCode).toBe(400);
    const requests = await Promise.all([requestLock(id, student, key), requestLock(id)]);
    expect(requests.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    // The winning request can be either one, so learn its key from the audit.
    const allEvents = await database.db.select().from(enrollmentEvents).where(eq(enrollmentEvents.enrollmentId, id));
    const requestEvent = allEvents.find((event) => event.eventType === 'EnrollmentLockRequested')!;
    expect(allEvents.filter((event) => event.eventType === 'EnrollmentLockRequested')).toHaveLength(1);
    expect((await requestLock(id, student, requestEvent.idempotencyKey)).json().lockRequest.status).toBe('PENDING');
    expect(await state(id)).toMatchObject({ status: 'ACTIVE', lockRequestStatus: 'PENDING', lockRequestReason: 'Pausa acadêmica' });
    expect(harness.academicCatalog.classroom(room.classroomGroupId)?.enrolledCount).toBe(1);
    expect((await action(id, 'lock-request/approve', unlinkedStaff)).statusCode).toBe(403);
    expect((await action(id, 'lock-request/approve', student)).statusCode).toBe(403);

    const approvalKey = randomUUID();
    harness.academicCatalog.failNextReleaseWith(new Error('simulated release failure'));
    const failed = await action(id, 'lock-request/approve', staff, undefined, approvalKey);
    expect(failed.statusCode, failed.body).toBe(500);
    expect(await audit(approvalKey)).toHaveLength(0);
    expect(await state(id)).toMatchObject({ status: 'ACTIVE', lockRequestStatus: 'PENDING' });
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 1, version: 2 });

    const approved = await action(id, 'lock-request/approve', staff, undefined, approvalKey);
    expect(approved.statusCode, approved.body).toBe(200);
    expect(approved.json()).toMatchObject({ status: 'LOCKED', statusReason: 'Pausa acadêmica', lockRequest: {
      status: 'APPROVED', decidedById: staffId, decidedAt: expect.stringMatching(/\.\d{3}Z$/),
    } });
    expect(await audit(approvalKey)).toEqual(expect.arrayContaining([
      expect.objectContaining({ eventType: 'EnrollmentLockRequestApproved', commandEvent: true }),
      expect.objectContaining({ eventType: 'EnrollmentLocked', commandEvent: false }),
    ]));
    expect(await audit(approvalKey)).toHaveLength(2);
    const replay = await requestLock(id, student, requestEvent.idempotencyKey);
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(approved.json());
    expect(await audit(requestEvent.idempotencyKey)).toHaveLength(1);
    expect((await action(id, 'lock-request/approve', staff, undefined, approvalKey)).json()).toEqual(approved.json());
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 0, version: 3 });
    expect(harness.academicCatalog.releases.find((entry) => entry.input.idempotencyKey === approvalKey)?.transaction).toBeDefined();
    expect((await action(id, 'lock-request/approve', staff)).json().code).toBe('ENROLLMENT_LOCK_REQUEST_NOT_PENDING');

    await active({ ...room.payload, studentId: otherStudentId });
    expect((await action(id, 'reactivate', staff)).statusCode).toBe(422);
    expect((await action(id, 'cancel', coordinator, { reason: '   ' })).statusCode).toBe(400);
    expect((await action(id, 'cancel', coordinator, { reason: 'Desistência' })).statusCode).toBe(204);
    expect(await state(id)).toMatchObject({ status: 'CANCELED' });
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 1, version: 4 });
  });

  it('IT-ENR-01 rejeita, permite desistência e aplica decisões automáticas', async () => {
    const room = classroom();
    const id = await createPending(room.payload);
    expect((await requestLock(id)).statusCode).toBe(409);
    expect((await action(id, 'activate', staff)).statusCode).toBe(204);
    expect((await action(id, 'lock-request/cancel', student)).statusCode).toBe(409);
    expect((await requestLock(id)).statusCode).toBe(200);
    expect((await action(id, 'lock-request/reject', staff, {})).statusCode).toBe(400);
    expect((await action(id, 'lock-request/reject', staff, { response: 'Parecer' })).json().lockRequest.status).toBe('REJECTED');
    expect(await state(id)).toMatchObject({ status: 'ACTIVE', lockRequestStatus: 'REJECTED' });
    expect((await requestLock(id)).statusCode).toBe(200);
    expect((await action(id, 'lock-request/cancel', student)).json().lockRequest.status).toBe('CANCELED');
    expect((await requestLock(id)).statusCode).toBe(200);
    expect((await action(id, 'lock', staff)).statusCode).toBe(204);
    expect(await state(id)).toMatchObject({ status: 'LOCKED', lockRequestStatus: 'APPROVED', lockRequestDecidedById: staffId });
    expect((await action(id, 'reactivate', staff)).statusCode).toBe(204);
    expect((await requestLock(id)).statusCode).toBe(200);
    expect((await action(id, 'cancel', coordinator, { reason: 'Cancelado' })).statusCode).toBe(204);
    expect(await state(id)).toMatchObject({ status: 'CANCELED', lockRequestStatus: 'CANCELED' });
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 0, version: 5 });
  });

  it('IT-SEC-02, IT-ENR-01 e IT-FAC-27 aplicam titularidade, máscara e contato em lote', async () => {
    const room = classroom();
    const mine = await active(room.payload);
    const myOtherTerm = await active({ ...room.payload, sortKey: 2 });
    const theirs = await active({ ...room.payload, studentId: otherStudentId });
    await requestLock(mine);
    await requestLock(myOtherTerm);
    const filter = `classroomGroupId=${room.classroomGroupId}`;
    const get = (cookie: string, query: string) => harness.call({ method: 'GET', url: `${prefix}?${filter}&${query}`, cookie });
    const before = harness.people.contactCalls.length;
    const page = await get(staff, 'lockRequestStatus=PENDING&limit=1');
    expect(page.statusCode, page.body).toBe(200);
    expect(page.json().meta).toEqual({ page: 1, limit: 1, total: 2 });
    expect(page.json().data[0]).toMatchObject({ enrollmentId: myOtherTerm, student: { memberId: studentId, phone: '+55 (19) 9 9999-8888' } });
    expect(harness.people.contactCalls.slice(before)).toEqual([{ memberIds: [studentId], correlationId: expect.any(String) }]);
    const list = await get(staff, 'ignored=1');
    expect(list.json().data).toEqual(expect.arrayContaining([expect.objectContaining({ enrollmentId: theirs, student: null })]));
    expect(harness.people.contactCalls.at(-1)?.memberIds.sort()).toEqual([studentId, otherStudentId].sort());
    expect((await get(student, '')).json().data).toHaveLength(2);
    expect((await get(student, `studentId=${otherStudentId}`)).statusCode).toBe(403);
    expect((await get(teacher, 'lockRequestStatus=PENDING')).statusCode).toBe(403);
    expect((await get(teacher, '')).json().data.every((row: { lockRequest: unknown }) => row.lockRequest === null)).toBe(true);
    expect((await get(staff, 'page=0')).statusCode).toBe(400);
    expect((await get(staff, 'limit=101')).statusCode).toBe(400);
    const lastContactCall = harness.people.contactCalls.length;
    expect((await get(staff, 'page=500')).json()).toEqual({ data: [], meta: { page: 500, limit: 20, total: 3 } });
    expect(harness.people.contactCalls).toHaveLength(lastContactCall);
    harness.people.failNextCallWith(new Error('simulated contacts failure'));
    expect((await get(staff, '')).statusCode).toBe(500);

    const input = { actorUserId: studentUserId, actorRole: 'STUDENT', actorMemberId: studentId, correlationId: randomUUID() };
    await expect(harness.enrollmentServices.getEnrollment.execute({ ...input, enrollmentId: mine })).resolves.toMatchObject({
      enrollment: { enrollmentId: mine },
    });
    await expect(harness.enrollmentServices.getEnrollment.execute({ ...input, enrollmentId: theirs })).rejects.toMatchObject({ status: 403 });
    expect((await harness.call({ method: 'GET', url: `${prefix}/${mine}`, cookie: student })).statusCode).toBe(404);
  });

  it('IT-FAC-07 e IT-FAC-30 aplicam o conjunto final, os mínimos e a sincronização na transação', async () => {
    const room = classroom();
    const id = await active({ ...room.payload, subjectIds: [room.first, room.second] });
    const change = (subjectIds: string[], key = randomUUID()) => harness.call({
      method: 'PUT', url: `${prefix}/${id}/subjects`, cookie: staff, payload: { subjectIds }, key,
    });
    harness.academicCatalog.seedMinimums(room.classroomGroupId, 1, { minSubjects: 2, minCredits: null, creditsBySubjectId: null });
    expect((await change([room.first])).statusCode).toBe(422);
    harness.academicCatalog.seedMinimums(room.classroomGroupId, 1, {
      minSubjects: 1, minCredits: 3, creditsBySubjectId: { [room.first]: 2, [room.second]: 3, [room.conflict]: 4 },
    });
    expect((await change([room.first])).statusCode).toBe(422);
    expect((await change([room.first, room.conflict])).statusCode).toBe(422);
    expect((await change([])).statusCode).toBe(400);
    const key = randomUUID();
    harness.attendanceTracking.failNextCallWith(new Error('failed synchronization'));
    expect((await change([room.conflict, room.second], key)).statusCode).toBe(500);
    expect(await state(id)).toMatchObject({ subjectIds: [room.first, room.second] });
    expect(await audit(key)).toHaveLength(0);

    expect((await change([room.conflict, room.second], key)).statusCode).toBe(204);
    expect((await change([room.conflict, room.second], key)).statusCode).toBe(204);
    expect(await state(id)).toMatchObject({ subjectIds: [room.conflict, room.second] });
    expect(await audit(key)).toEqual([expect.objectContaining({ eventType: 'EnrollmentSubjectsUpdated' })]);
    const outputs = harness.attendanceTracking.synchronizations.filter((entry) => entry.input.idempotencyKey === key);
    expect(outputs).toHaveLength(2);
    expect(outputs[1]).toMatchObject({ input: { previousSubjectIds: [room.first, room.second], subjectIds: [room.conflict, room.second] },
      transaction: expect.anything() });
    const count = harness.attendanceTracking.synchronizations.length;
    expect((await change([room.conflict, room.second])).statusCode).toBe(204);
    const pending = await createPending({ ...room.payload, studentId: otherStudentId });
    expect((await harness.call({ method: 'PUT', url: `${prefix}/${pending}/subjects`, cookie: staff, payload: { subjectIds: [room.second] } }))
      .statusCode).toBe(204);
    expect(harness.attendanceTracking.synchronizations).toHaveLength(count);
  });

  it('IT-FAC-01 e IT-FAC-10 mapeiam conflito de versão e reativam apenas turma elegível', async () => {
    const room = classroom(2);
    const id = await createPending(room.payload);
    const key = randomUUID();
    harness.academicCatalog.failNextReserveWith(Object.assign(new Error('version changed'), {
      code: 'ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT',
    }));
    const conflict = await action(id, 'activate', staff, undefined, key);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().code).toBe('ENROLLMENT_OPTIMISTIC_LOCK_CONFLICT');
    expect(await audit(key)).toHaveLength(0);
    expect(await state(id)).toMatchObject({ status: 'PENDING' });
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 0, version: 1 });
    expect((await action(id, 'activate', staff, undefined, key)).statusCode).toBe(204);
    expect((await action(id, 'lock', staff)).statusCode).toBe(204);
    const locked = harness.academicCatalog.classroom(room.classroomGroupId)!;
    for (const status of ['CLOSED', 'CANCELED'] as const) {
      harness.academicCatalog.seedClassroom({ ...locked, status });
      expect((await action(id, 'reactivate', staff)).statusCode).toBe(422);
      expect(await state(id)).toMatchObject({ status: 'LOCKED' });
      expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 0, version: 3 });
    }
    harness.academicCatalog.seedClassroom({ ...locked, status: 'IN_PROGRESS' });
    expect((await action(id, 'reactivate', staff)).statusCode).toBe(204);
    expect(await state(id)).toMatchObject({ status: 'ACTIVE', statusReason: null });
    expect(harness.academicCatalog.classroom(room.classroomGroupId)).toMatchObject({ enrolledCount: 1, version: 4 });
    expect(harness.academicCatalog.reserves.at(-1)?.input).toMatchObject({ allowInProgress: true, expectedVersion: 3 });
  });

  it('IT-FAC-09 bloqueia pendências e permite FAILED com frequência abaixo do mínimo', async () => {
    const room = classroom();
    const id = await active(room.payload);
    const lessonId = uuidv7();
    harness.lessons.seedLesson({ lessonId, classroomGroupId: room.classroomGroupId, subjectId: room.first, status: 'SCHEDULED' });
    expect((await action(id, 'conclude', coordinator, { outcome: 'FAILED' })).json().code).toBe('ENROLLMENT_CLOSURE_PREREQUISITES_NOT_MET');
    harness.lessons.seedLesson({ lessonId, classroomGroupId: room.classroomGroupId, subjectId: room.first, status: 'TAUGHT' });
    harness.attendanceTracking.seedAttendance(id, { [room.first]: { pending: 1, percentage: 60 } });
    expect((await action(id, 'conclude', coordinator, { outcome: 'FAILED' })).statusCode).toBe(422);
    harness.attendanceTracking.seedAttendance(id, { [room.first]: { pending: 0, percentage: 60 } });
    expect((await action(id, 'conclude', coordinator, { outcome: 'COMPLETED' })).statusCode).toBe(422);
    expect(await state(id)).toMatchObject({ status: 'ACTIVE' });
    expect((await action(id, 'conclude', coordinator, { outcome: 'FAILED' })).statusCode).toBe(204);
    expect(await state(id)).toMatchObject({ status: 'FAILED' });
  });
});
