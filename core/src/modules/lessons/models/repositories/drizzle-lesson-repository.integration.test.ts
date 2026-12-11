import { describe, expect, it } from 'vitest';
import { Lesson } from '../domain/lesson';

describe('DrizzleORMLessonRepository contract & snapshot invariants', () => {
  it('preserves snapshot fields and attachments across rehydration', () => {
    const fileId = '0195a1b2-c3d4-7000-8000-000000000901';
    const lesson = Lesson.create({
      classroomGroupId: '0195a1b2-c3d4-7000-8000-000000000020',
      subjectId: '0195a1b2-c3d4-7000-8000-000000000101',
      memberId: '0195a1b2-c3d4-7000-8000-000000000005',
      content: 'Conteúdo de repositório',
      scheduledFor: '2026-12-07',
      startTime: '08:00',
      endTime: '09:40',
      lessonDurationMinutes: 100,
      room: 'Laboratório 9',
    });

    lesson.addFile(fileId);
    const snap = lesson.toSnapshot();
    const rehydrated = Lesson.with(snap);

    expect(rehydrated.lessonId).toBe(snap.lessonId);
    expect(rehydrated.room).toBe('Laboratório 9');
    expect(rehydrated.fileIds).toEqual([fileId]);
    expect(rehydrated.toSnapshot()).toEqual(snap);
  });
});