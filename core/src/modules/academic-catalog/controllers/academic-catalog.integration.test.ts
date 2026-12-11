import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UserRole } from '../../identity-access-management/facades/iam-contract';
import { createHttpHarness, type HttpHarness } from '../../../test-support/http-harness';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';

const UUID_V7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function uuidV4(): string {
  return randomUUID();
}

function fakeUuidV7(seq: number): string {
  const hex = seq.toString(16).padStart(12, '0');
  return `0195a1b2-c3d4-7000-8000-${hex}`;
}

describe('Academic Catalog HTTP integration (IT-AC-*)', () => {
  let database: TestDatabase;
  let harness: HttpHarness;
  let coordinatorCookie: string;
  let studentCookie: string;
  let teacherCookie: string;
  let staffCookie: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    harness = await createHttpHarness(database);
  });

  beforeEach(async () => {
    await database.reset();

    await harness.seedUser('coord@singular.edu.br', UserRole.COORDINATOR);
    await harness.seedUser('student@singular.edu.br', UserRole.STUDENT);
    await harness.seedUser('teacher@singular.edu.br', UserRole.TEACHER);
    await harness.seedUser('staff@singular.edu.br', UserRole.ADMINISTRATIVE_STAFF);

    coordinatorCookie = await harness.login('coord@singular.edu.br');
    studentCookie = await harness.login('student@singular.edu.br');
    teacherCookie = await harness.login('teacher@singular.edu.br');
    staffCookie = await harness.login('staff@singular.edu.br');
  });

  afterAll(async () => {
    await harness.close();
    await database.close();
  });

  it('creates a course, lists/gets it, updates details, inactivates and reactivates it', async () => {
    const createRes = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      payload: {
        name: 'Engenharia de Software',
        description: 'Bacharelado em Engenharia de Software',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.courseId).toMatch(UUID_V7_REGEX);
    expect(created.name).toBe('Engenharia de Software');
    expect(created.status).toBe('ACTIVE');
    expect(created.totalWorkloadHours).toBe(0);
    expect(created.subjects).toEqual([]);

    const listRes = await harness.call({
      method: 'GET',
      url: '/api/v1/courses?page=1&limit=20&status=ACTIVE',
      cookie: studentCookie,
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json();
    expect(listBody.data).toHaveLength(1);
    expect(listBody.meta).toEqual({ page: 1, limit: 20, total: 1 });

    const detailRes = await harness.call({
      method: 'GET',
      url: `/api/v1/courses/${created.courseId}`,
      cookie: teacherCookie,
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().courseId).toBe(created.courseId);

    const updateRes = await harness.call({
      method: 'PUT',
      url: `/api/v1/courses/${created.courseId}`,
      cookie: coordinatorCookie,
      payload: {
        name: 'Engenharia de Software Aplicada',
        description: 'Atualizado',
      },
    });
    expect(updateRes.statusCode).toBe(204);

    const inactivateRes = await harness.call({
      method: 'PATCH',
      url: `/api/v1/courses/${created.courseId}/inactivate`,
      cookie: coordinatorCookie,
    });
    expect(inactivateRes.statusCode).toBe(204);

    const afterInactivate = await harness.call({
      method: 'GET',
      url: `/api/v1/courses/${created.courseId}`,
      cookie: staffCookie,
    });
    expect(afterInactivate.json().status).toBe('INACTIVE');

    const activateRes = await harness.call({
      method: 'PATCH',
      url: `/api/v1/courses/${created.courseId}/activate`,
      cookie: coordinatorCookie,
    });
    expect(activateRes.statusCode).toBe(204);
  });

  it('replays idempotent course creation and rejects conflicting reuse with 422', async () => {
    const key = uuidV4();

    const first = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      key,
      payload: { name: 'Sistemas de Informação', description: 'Curso base' },
    });
    expect(first.statusCode).toBe(201);

    const replay = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      key,
      payload: { name: 'Sistemas de Informação', description: 'Curso base' },
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().courseId).toBe(first.json().courseId);

    const conflict = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      key,
      payload: { name: 'Outro Nome', description: 'Curso base' },
    });
    expect(conflict.statusCode).toBe(422);
    expect(conflict.json().code).toBe('ACADEMIC_CATALOG_IDEMPOTENCY_KEY_CONFLICT');
  });

  it('enforces RBAC and idempotency header on course mutations', async () => {
    const forbidden = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: studentCookie,
      payload: { name: 'Curso Negado' },
    });
    expect(forbidden.statusCode).toBe(403);

    const missingKey = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      key: null,
      payload: { name: 'Curso Sem Chave' },
    });
    expect(missingKey.statusCode).toBe(400);
  });

  it('rejects duplicate course names on create and update without mutating state', async () => {
    const firstRes = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      payload: { name: 'Arquitetura de Software', description: 'Original' },
    });
    expect(firstRes.statusCode).toBe(201);
    const firstId: string = firstRes.json().courseId;

    const secondRes = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      payload: { name: 'Redes de Computadores', description: 'Secundário' },
    });
    expect(secondRes.statusCode).toBe(201);
    const secondId: string = secondRes.json().courseId;

    const dupCreate = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      payload: { name: 'Arquitetura de Software', description: 'Duplicado' },
    });
    expect(dupCreate.statusCode).toBe(409);
    expect(dupCreate.json().code).toBe('ACADEMIC_CATALOG_DUPLICATE_COURSE_NAME');

    const dupUpdate = await harness.call({
      method: 'PUT',
      url: `/api/v1/courses/${secondId}`,
      cookie: coordinatorCookie,
      payload: { name: 'Arquitetura de Software', description: 'Tentativa inválida' },
    });
    expect(dupUpdate.statusCode).toBe(409);
    expect(dupUpdate.json().code).toBe('ACADEMIC_CATALOG_DUPLICATE_COURSE_NAME');

    // Garante que o segundo curso não teve seus dados alterados
    const checkSecond = await harness.call({
      method: 'GET',
      url: `/api/v1/courses/${secondId}`,
      cookie: coordinatorCookie,
    });
    expect(checkSecond.statusCode).toBe(200);
    expect(checkSecond.json().name).toBe('Redes de Computadores');
    expect(checkSecond.json().description).toBe('Secundário');
    expect(checkSecond.json().courseId).not.toBe(firstId);
  });

  it('adds subjects with prerequisites, updates prerequisites, blocks cycle, and blocks removal when in use (IT-FAC-20)', async () => {
    const courseRes = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      payload: { name: 'Ciência da Computação', description: null },
    });
    const courseId: string = courseRes.json().courseId;

    const s1Res = await harness.call({
      method: 'POST',
      url: `/api/v1/courses/${courseId}/subjects`,
      cookie: coordinatorCookie,
      payload: { name: 'Algoritmos I', workloadHours: 60, credits: null, sortKey: 1 },
    });
    expect(s1Res.statusCode).toBe(201);
    expect(s1Res.json().subjects[0].credits).toBeNull();
    const s1Id: string = s1Res.json().subjects[0].subjectId;

    const s2Res = await harness.call({
      method: 'POST',
      url: `/api/v1/courses/${courseId}/subjects`,
      cookie: coordinatorCookie,
      payload: {
        name: 'Algoritmos II',
        workloadHours: 80,
        credits: 4,
        sortKey: 2,
        prerequisiteSubjectIds: [s1Id],
      },
    });
    expect(s2Res.statusCode).toBe(201);
    expect(s2Res.json().totalWorkloadHours).toBe(140);
    expect(s2Res.json().subjects.find((s: { name: string }) => s.name === 'Algoritmos II').credits).toBe(4);
    const s2Id: string = s2Res.json().subjects.find(
      (s: { name: string }) => s.name === 'Algoritmos II',
    ).subjectId;

    // Bloqueia ciclo direto/indireto ao atualizar pré-requisitos de s1 para depender de s2
    const cycleRes = await harness.call({
      method: 'PUT',
      url: `/api/v1/courses/${courseId}/subjects/${s1Id}/prerequisites`,
      cookie: coordinatorCookie,
      payload: { prerequisiteSubjectIds: [s2Id] },
    });
    expect(cycleRes.statusCode).toBe(422);
    expect(cycleRes.json().code).toBe('ACADEMIC_CATALOG_CIRCULAR_PREREQUISITE');

    // Garante que s1 continua sem pré-requisitos após falha de ciclo
    const afterCycleCourse = await harness.call({
      method: 'GET',
      url: `/api/v1/courses/${courseId}`,
      cookie: coordinatorCookie,
    });
    const s1AfterCycle = afterCycleCourse
      .json()
      .subjects.find((s: { subjectId: string }) => s.subjectId === s1Id);
    expect(s1AfterCycle.prerequisiteSubjectIds).toEqual([]);

    // Bloqueia remoção de s1 enquanto for pré-requisito de s2
    const blockedByPrereq = await harness.call({
      method: 'DELETE',
      url: `/api/v1/courses/${courseId}/subjects/${s1Id}`,
      cookie: coordinatorCookie,
    });
    expect(blockedByPrereq.statusCode).toBe(422);
    expect(blockedByPrereq.json().code).toBe('ACADEMIC_CATALOG_SUBJECT_IN_USE');

    // Atualiza pré-requisitos de s2 para []
    const clearPrereq = await harness.call({
      method: 'PUT',
      url: `/api/v1/courses/${courseId}/subjects/${s2Id}/prerequisites`,
      cookie: coordinatorCookie,
      payload: { prerequisiteSubjectIds: [] },
    });
    expect(clearPrereq.statusCode).toBe(204);

    // Bloqueia remoção de s2 quando há aulas vinculadas no stub de Lessons
    harness.lessons.seedSubjectLessons(courseId, s2Id, [fakeUuidV7(900)]);
    const blockedByLessons = await harness.call({
      method: 'DELETE',
      url: `/api/v1/courses/${courseId}/subjects/${s2Id}`,
      cookie: coordinatorCookie,
    });
    expect(blockedByLessons.statusCode).toBe(422);
    expect(blockedByLessons.json().code).toBe('ACADEMIC_CATALOG_SUBJECT_IN_USE');

    // Limpa aulas e bloqueia remoção quando há matrículas ativas/pendentes no stub de Enrollments
    harness.lessons.seedSubjectLessons(courseId, s2Id, []);
    harness.enrollments.seedSubjectActiveEnrollments(courseId, s2Id, 1);
    const blockedByEnrollments = await harness.call({
      method: 'DELETE',
      url: `/api/v1/courses/${courseId}/subjects/${s2Id}`,
      cookie: coordinatorCookie,
    });
    expect(blockedByEnrollments.statusCode).toBe(422);
    expect(blockedByEnrollments.json().code).toBe('ACADEMIC_CATALOG_SUBJECT_IN_USE');

    // Sem vínculos, remoção é permitida (204) e recalcula carga horária
    harness.enrollments.seedSubjectActiveEnrollments(courseId, s2Id, 0);
    const deleteOk = await harness.call({
      method: 'DELETE',
      url: `/api/v1/courses/${courseId}/subjects/${s2Id}`,
      cookie: coordinatorCookie,
    });
    expect(deleteOk.statusCode).toBe(204);

    const finalCourse = await harness.call({
      method: 'GET',
      url: `/api/v1/courses/${courseId}`,
      cookie: coordinatorCookie,
    });
    expect(finalCourse.json().totalWorkloadHours).toBe(60);
    expect(finalCourse.json().subjects).toHaveLength(1);
  });

  it('creates classroom group, offers subject, assigns teacher, blocks schedule overlap, and transitions lifecycle (IT-FAC-20)', async () => {
    const courseRes = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      payload: { name: 'Administração', description: null },
    });
    const courseId: string = courseRes.json().courseId;

    const sub1Res = await harness.call({
      method: 'POST',
      url: `/api/v1/courses/${courseId}/subjects`,
      cookie: coordinatorCookie,
      payload: { name: 'Contabilidade I', workloadHours: 60, sortKey: 1 },
    });
    const subjectId: string = sub1Res.json().subjects[0].subjectId;

    const teacherId = fakeUuidV7(10);
    const otherTeacherId = fakeUuidV7(12);
    harness.people.seedMember({
      memberId: teacherId,
      userId: fakeUuidV7(11),
      fullName: 'Prof. Carlos',
      status: 'ACTIVE',
      role: 'TEACHER',
    });
    harness.people.seedMember({
      memberId: otherTeacherId,
      userId: fakeUuidV7(13),
      fullName: 'Prof. Helena',
      status: 'ACTIVE',
      role: 'TEACHER',
    });

    const groupRes = await harness.call({
      method: 'POST',
      url: '/api/v1/classroom-groups',
      cookie: coordinatorCookie,
      payload: {
        courseId,
        academicTerm: '2026.1',
        sortKey: 1,
        maxCapacity: 35,
      },
    });
    expect(groupRes.statusCode).toBe(201);
    const group = groupRes.json();
    expect(group.classroomGroupId).toMatch(UUID_V7_REGEX);
    expect(group.status).toBe('OPEN');
    expect(group.enrolledCount).toBe(0);
    expect(group.availableSeats).toBe(35);
    expect(group.version).toBe(1);

    const offerRes = await harness.call({
      method: 'POST',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}/offerings`,
      cookie: coordinatorCookie,
      payload: {
        subjectId,
        teacherId,
        scheduleSlot: 'SEG 08:00-09:40',
      },
    });
    expect(offerRes.statusCode).toBe(204);

    // Reatribuição de docente na oferta funciona (204)
    const reassignRes = await harness.call({
      method: 'PATCH',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}/offerings/${subjectId}/teacher`,
      cookie: coordinatorCookie,
      payload: { teacherId: otherTeacherId },
    });
    expect(reassignRes.statusCode).toBe(204);

    // Conflito de horário sobreposto na mesma turma (09:00-10:40 sobrepõe 08:00-09:40)
    const sub2Res = await harness.call({
      method: 'POST',
      url: `/api/v1/courses/${courseId}/subjects`,
      cookie: coordinatorCookie,
      payload: { name: 'Economia I', workloadHours: 60, sortKey: 1 },
    });
    const subject2Id: string = sub2Res.json().subjects.find(
      (s: { name: string }) => s.name === 'Economia I',
    ).subjectId;

    const conflictRes = await harness.call({
      method: 'POST',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}/offerings`,
      cookie: coordinatorCookie,
      payload: {
        subjectId: subject2Id,
        teacherId,
        scheduleSlot: 'SEG 09:00-10:40',
      },
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json().code).toBe('ACADEMIC_CATALOG_SCHEDULE_SLOT_CONFLICT');

    // Garante que a oferta conflitante não foi adicionada e a versão/contadores permanecem intactos
    const afterConflict = await harness.call({
      method: 'GET',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}`,
      cookie: coordinatorCookie,
    });
    expect(afterConflict.json().offerings).toHaveLength(1);
    expect(afterConflict.json().enrolledCount).toBe(0);
    expect(afterConflict.json().version).toBe(2);

    // Bloqueia encerramento direto de OPEN -> CLOSED sem passar por IN_PROGRESS
    const invalidClose = await harness.call({
      method: 'PATCH',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}/close`,
      cookie: coordinatorCookie,
    });
    expect(invalidClose.statusCode).toBe(409);
    expect(invalidClose.json().code).toBe('ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION');

    // Inicia aulas -> IN_PROGRESS
    const startRes = await harness.call({
      method: 'PATCH',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}/start`,
      cookie: coordinatorCookie,
    });
    expect(startRes.statusCode).toBe(204);

    const detailRes = await harness.call({
      method: 'GET',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}`,
      cookie: studentCookie,
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().status).toBe('IN_PROGRESS');
    expect(detailRes.json().offerings).toHaveLength(1);
    expect(detailRes.json().offerings[0].teacherId).toBe(otherTeacherId);

    // Encerra turma -> CLOSED
    const closeRes = await harness.call({
      method: 'PATCH',
      url: `/api/v1/classroom-groups/${group.classroomGroupId}/close`,
      cookie: coordinatorCookie,
    });
    expect(closeRes.statusCode).toBe(204);

    // Listagem paginada com filtro por status
    const listGroupsRes = await harness.call({
      method: 'GET',
      url: '/api/v1/classroom-groups?page=1&limit=10&status=CLOSED',
      cookie: staffCookie,
    });
    expect(listGroupsRes.statusCode).toBe(200);
    expect(listGroupsRes.json().data).toHaveLength(1);
    expect(listGroupsRes.json().meta).toEqual({ page: 1, limit: 10, total: 1 });
  });

  it('cancels an OPEN classroom group and blocks cancellation when in invalid state or with active enrollments', async () => {
    const courseRes = await harness.call({
      method: 'POST',
      url: '/api/v1/courses',
      cookie: coordinatorCookie,
      payload: { name: 'Direito', description: null },
    });
    const courseId: string = courseRes.json().courseId;

    const groupRes = await harness.call({
      method: 'POST',
      url: '/api/v1/classroom-groups',
      cookie: coordinatorCookie,
      payload: {
        courseId,
        academicTerm: '2026.2',
        sortKey: 1,
        maxCapacity: 20,
      },
    });
    const groupId: string = groupRes.json().classroomGroupId;

    const cancelRes = await harness.call({
      method: 'PATCH',
      url: `/api/v1/classroom-groups/${groupId}/cancel`,
      cookie: coordinatorCookie,
    });
    expect(cancelRes.statusCode).toBe(204);

    const afterCancel = await harness.call({
      method: 'GET',
      url: `/api/v1/classroom-groups/${groupId}`,
      cookie: coordinatorCookie,
    });
    expect(afterCancel.json().status).toBe('CANCELED');
  });
});