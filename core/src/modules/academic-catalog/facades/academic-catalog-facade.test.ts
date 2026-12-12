import { describe, expect, it } from 'vitest';
import type { ClassroomGroupRepository } from '../models/repositories/classroom-group-repository';
import type { CourseRepository } from '../models/repositories/course-repository';
import type { SubjectRepository } from '../models/repositories/subject-repository';
import { AcademicCatalogFacade } from './academic-catalog-facade';

const courseId = '11111111-1111-4111-8111-111111111111';
const groupId = '22222222-2222-4222-8222-222222222222';
const basics = '33333333-3333-4333-8333-333333333333';
const advanced = '44444444-4444-4444-8444-444444444444';

function facade(): AcademicCatalogFacade {
  const course = {
    courseId,
    status: 'ACTIVE',
    subjects: [
      { subjectId: basics, prerequisiteSubjectIds: [] },
      { subjectId: advanced, prerequisiteSubjectIds: [basics] },
    ],
  };
  const group = {
    classroomGroupId: groupId,
    courseId,
    status: 'OPEN',
    availableSeats: 10,
    version: 3,
    offerings: [
      { subjectId: basics, scheduleSlot: 'SEG 08:00-10:00' },
      { subjectId: advanced, scheduleSlot: 'TER 08:00-10:00' },
    ],
  };
  return new AcademicCatalogFacade(
    { findById: async () => course } as unknown as CourseRepository,
    {} as SubjectRepository,
    { findById: async () => group } as unknown as ClassroomGroupRepository,
  );
}

describe('AcademicCatalogFacade.validateEnrollmentSelection', () => {
  it('aponta a disciplina e o pré-requisito pendente em issues', async () => {
    const result = await facade().validateEnrollmentSelection({
      studentId: '55555555-5555-4555-8555-555555555555',
      courseId,
      classroomGroupId: groupId,
      sortKey: 1,
      subjectIds: [basics, advanced],
      completedSubjectIds: [],
      correlationId: 'test',
    });

    expect(result.failure).toBe('INVALID_SUBJECTS');
    expect(result.issues).toEqual([
      { field: `subjectIds.${advanced}.prerequisites.${basics}`, message: expect.any(String) },
    ]);
  });

  it('aceita a seleção quando o pré-requisito já foi concluído', async () => {
    const result = await facade().validateEnrollmentSelection({
      studentId: '55555555-5555-4555-8555-555555555555',
      courseId,
      classroomGroupId: groupId,
      sortKey: 1,
      subjectIds: [advanced],
      completedSubjectIds: [basics],
      correlationId: 'test',
    });

    expect(result.isValid).toBe(true);
    expect(result.issues).toEqual([]);
  });
});
