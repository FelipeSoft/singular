import { describe, expect, it } from 'vitest';
import { Lesson } from './lesson';
import { LessonsDomainError } from './lessons-domain-error';

const CLASSROOM_ID = '0195a1b2-c3d4-7000-8000-000000000020';
const SUBJECT_ID = '0195a1b2-c3d4-7000-8000-000000000101';
const MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000005';
const FILE_1 = '0195a1b2-c3d4-7000-8000-000000000901';
const FILE_2 = '0195a1b2-c3d4-7000-8000-000000000902';

function makeValidLesson(overrides: Partial<Parameters<typeof Lesson.create>[0]> = {}): Lesson {
  return Lesson.create({
    classroomGroupId: CLASSROOM_ID,
    subjectId: SUBJECT_ID,
    memberId: MEMBER_ID,
    content: 'Plano inicial de aula',
    scheduledFor: '2026-12-07',
    startTime: '08:00',
    endTime: '09:40',
    lessonDurationMinutes: 100,
    room: 'Laboratório 9',
    ...overrides,
  });
}

describe('Lesson domain entity (UT-LES-01..05)', () => {
  it('UT-LES-01: creates a SCHEDULED lesson with UUIDv7 and empty fileIds', () => {
    const lesson = makeValidLesson();

    expect(lesson.lessonId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(lesson.status).toBe('SCHEDULED');
    expect(lesson.fileIds).toEqual([]);
    expect(lesson.room).toBe('Laboratório 9');
  });

  it('UT-LES-02: rejects invalid time ranges and inconsistent durations', () => {
    expect(() =>
      makeValidLesson({ startTime: '09:40', endTime: '08:00', lessonDurationMinutes: 100 }),
    ).toThrow(LessonsDomainError);

    expect(() =>
      makeValidLesson({ startTime: '09:00', endTime: '09:00', lessonDurationMinutes: 60 }),
    ).toThrow(LessonsDomainError);

    expect(() =>
      makeValidLesson({ startTime: '08:00', endTime: '09:40', lessonDurationMinutes: 0 }),
    ).toThrow(LessonsDomainError);

    expect(() =>
      makeValidLesson({ startTime: '08:00', endTime: '09:40', lessonDurationMinutes: 50 }),
    ).toThrow(LessonsDomainError);
  });

  it('UT-LES-03: manages attachments in SCHEDULED and TAUGHT and blocks duplicates/missing/CANCELED', () => {
    const lesson = makeValidLesson();

    lesson.addFile(FILE_1);
    lesson.addFile(FILE_2);
    expect(lesson.fileIds).toEqual([FILE_1, FILE_2]);

    expect(() => lesson.addFile(FILE_1)).toThrow(LessonsDomainError);
    expect(lesson.fileIds).toEqual([FILE_1, FILE_2]);

    expect(() => lesson.removeFile('0195a1b2-c3d4-7000-8000-000000000999')).toThrow(
      LessonsDomainError,
    );

    lesson.removeFile(FILE_1);
    expect(lesson.fileIds).toEqual([FILE_2]);

    lesson.teach('Conteúdo ministrado');
    lesson.addFile(FILE_1);
    expect(lesson.fileIds).toEqual([FILE_2, FILE_1]);

    const canceled = makeValidLesson();
    canceled.cancel('Cancelada antes de iniciar');
    expect(() => canceled.addFile(FILE_1)).toThrow(LessonsDomainError);
    expect(canceled.fileIds).toEqual([]);
  });

  it('UT-LES-04: marks lesson as TAUGHT only with non-empty content and non-future date, blocking invalid transitions', () => {
    const futureLesson = makeValidLesson({ scheduledFor: '2026-12-20' });
    expect(() => futureLesson.teach('Conteúdo futuro', '2026-12-10')).toThrow(LessonsDomainError);
    expect(futureLesson.status).toBe('SCHEDULED');

    const lesson = makeValidLesson({ scheduledFor: '2026-12-07' });
    expect(() => lesson.teach('   ', '2026-12-10')).toThrow();
    expect(lesson.status).toBe('SCHEDULED');

    lesson.teach('Aula ministrada com sucesso', '2026-12-10');
    expect(lesson.status).toBe('TAUGHT');
    expect(lesson.content).toBe('Aula ministrada com sucesso');

    expect(() => lesson.teach('Repetir', '2026-12-10')).toThrow(LessonsDomainError);
    expect(() => lesson.cancel('Não pode cancelar após ministrada')).toThrow(LessonsDomainError);
    expect(lesson.status).toBe('TAUGHT');
  });

  it('UT-LES-05: cancels SCHEDULED lesson with reason and forbids subsequent transitions', () => {
    const lesson = makeValidLesson();
    expect(() => lesson.cancel('   ')).toThrow();
    expect(lesson.status).toBe('SCHEDULED');

    lesson.cancel('Suspensão por atividade institucional');
    expect(lesson.status).toBe('CANCELED');

    expect(() => lesson.cancel('Novamente')).toThrow(LessonsDomainError);
    expect(() => lesson.teach('Tentar ministrar', '2026-12-10')).toThrow(LessonsDomainError);
    expect(lesson.status).toBe('CANCELED');
  });
});