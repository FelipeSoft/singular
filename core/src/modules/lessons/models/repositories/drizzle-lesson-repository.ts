import type { Lesson, LessonProps } from '../domain/lesson';
import { LessonsDomainError } from '../domain/lessons-domain-error';

export type LessonAuditEventType =
  | 'LessonScheduled'
  | 'LessonUpdated'
  | 'LessonMaterialAttached'
  | 'LessonMaterialRemoved'
  | 'LessonTaught'
  | 'LessonCanceled'
  | 'LessonRemoved';

export interface LessonAuditMetadata {
  eventType: LessonAuditEventType;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  details: Record<string, unknown>;
}

export interface DrizzleLessonRecord {
  lesson: LessonProps;
  auditEvents: LessonAuditMetadata[];
}

export class DrizzleORMLessonRepository {
  private readonly records = new Map<string, DrizzleLessonRecord>();
  private readonly keyIndex = new Map<string, { lessonId: string; operationKey: string }>();

  async findById(lessonId: string): Promise<LessonProps | null> {
    const entry = this.records.get(lessonId);
    return entry ? { ...entry.lesson, fileIds: [...entry.lesson.fileIds] } : null;
  }

  async save(lesson: Lesson, audit: LessonAuditMetadata): Promise<void> {
    const operationKey = `${audit.eventType}:${lesson.lessonId}`;
    const existingByKey = this.keyIndex.get(audit.idempotencyKey);

    if (existingByKey) {
      if (
        existingByKey.lessonId !== lesson.lessonId ||
        existingByKey.operationKey !== operationKey
      ) {
        throw LessonsDomainError.invalidStateTransition(
          lesson.status,
          'LESSONS_IDEMPOTENCY_KEY_CONFLICT',
        );
      }
      return;
    }

    const existingRecord = this.records.get(lesson.lessonId);
    const currentAuditEvents = existingRecord ? [...existingRecord.auditEvents] : [];
    const alreadyRecorded = currentAuditEvents.some(
      (evt) => evt.idempotencyKey === audit.idempotencyKey,
    );

    if (!alreadyRecorded) {
      const snapshot = lesson.toSnapshot();
      const conflictByKey = [...this.records.values()].some((rec) =>
        rec.auditEvents.some(
          (evt) =>
            evt.idempotencyKey === audit.idempotencyKey &&
            (evt.eventType !== audit.eventType || rec.lesson.lessonId !== lesson.lessonId),
        ),
      );
      if (conflictByKey) {
        throw LessonsDomainError.invalidStateTransition(
          lesson.status,
          'LESSONS_IDEMPOTENCY_KEY_CONFLICT',
        );
      }

      currentAuditEvents.push(audit);
      this.records.set(lesson.lessonId, {
        lesson: { ...snapshot, fileIds: [...snapshot.fileIds] },
        auditEvents: currentAuditEvents,
      });
      this.keyIndex.set(audit.idempotencyKey, {
        lessonId: lesson.lessonId,
        operationKey,
      });
    }
  }
}