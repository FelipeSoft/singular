import { randomUUID } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { ClassroomGroup } from '../models/domain/classroom-group';
import { Course } from '../models/domain/course';
import { DrizzleORMClassroomGroupRepository } from '../models/repositories/drizzle-classroom-group-repository';
import { DrizzleORMCourseRepository } from '../models/repositories/drizzle-course-repository';
import { DrizzleORMSubjectRepository } from '../models/repositories/drizzle-subject-repository';
import { AcademicCatalogFacade } from './academic-catalog-facade';

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);
const describeDb = hasTestDb ? describe : describe.skip;

describeDb('AcademicCatalogFacade real enrollment seams', () => {
  let database: TestDatabase;
  let courseRepository: DrizzleORMCourseRepository;
  let classroomRepository: DrizzleORMClassroomGroupRepository;
  let facade: AcademicCatalogFacade;

  beforeAll(async () => {
    database = await createTestDatabase();
    courseRepository = new DrizzleORMCourseRepository(database.db);
    classroomRepository = new DrizzleORMClassroomGroupRepository(database.db);
    facade = new AcademicCatalogFacade(
      courseRepository,
      new DrizzleORMSubjectRepository(database.db),
      classroomRepository,
    );
  });

  afterAll(async () => {
    await database?.dispose();
  });

  it('IT-FAC-01 and IT-FAC-30 read real seat counts and term minimums with independent credits', async () => {
    const actorId = uuidv7();
    const correlationId = uuidv7();
    const courseKey = randomUUID();
    const baseCourse = Course.create({ name: `Course ${uuidv7()}`, description: null });
    const courseId = baseCourse.courseId;
    const subjectWithCredits = baseCourse.addSubject({
      name: 'Subject with credits',
      workloadHours: 60,
      credits: 3,
      sortKey: 1,
    });
    const subjectWithoutCredits = baseCourse.addSubject({
      name: 'Subject without credits',
      workloadHours: 90,
      sortKey: 1,
    });
    baseCourse.addSubject({
      name: 'Other term',
      workloadHours: 30,
      credits: 4,
      sortKey: 2,
    });
    const course = Course.with({
      ...baseCourse.toSnapshot(),
      courseId,
      minSubjectsPerTerm: 2,
      minCreditsPerTerm: 7,
    });
    await courseRepository.create(course, courseKey, {
      aggregateType: 'COURSE',
      aggregateId: courseId,
      eventType: 'CourseCreated',
      actorId,
      correlationId,
      idempotencyKey: courseKey,
    });

    const groupBase = ClassroomGroup.create({
      courseId,
      academicTerm: '2099.1',
      sortKey: 1,
      maxCapacity: 2,
    });
    groupBase.offerSubject(subjectWithCredits.subjectId, uuidv7(), 'SEG 08:00-09:00');
    groupBase.offerSubject(subjectWithoutCredits.subjectId, uuidv7(), 'TER 08:00-09:00');
    const groupId = groupBase.classroomGroupId;
    const group = ClassroomGroup.with({
      ...groupBase.toSnapshot(),
      minSubjectsPerTerm: 1,
      minCreditsPerTerm: 5,
    });
    const groupKey = randomUUID();
    await classroomRepository.create(group, groupKey, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: groupId,
      eventType: 'ClassroomGroupCreated',
      actorId,
      correlationId,
      idempotencyKey: groupKey,
    });

    expect(await facade.getClassroomSeatState({
      classroomGroupId: uuidv7(),
      correlationId,
    })).toEqual({
      classroomStatus: null,
      classroomVersion: null,
      availableSeats: null,
    });
    expect(await facade.getClassroomSeatState({ classroomGroupId: groupId, correlationId }))
      .toMatchObject({ classroomStatus: 'OPEN', classroomVersion: 1, availableSeats: 2 });
    expect(await facade.getTermMinimumRequirements({
      courseId,
      classroomGroupId: groupId,
      sortKey: 1,
      correlationId,
    })).toEqual({
      minSubjects: 1,
      minCredits: 5,
      creditsBySubjectId: { [subjectWithCredits.subjectId]: 3 },
    });

    await facade.reserveClassroomSeat({
      idempotencyKey: randomUUID(),
      enrollmentId: uuidv7(),
      classroomGroupId: groupId,
      expectedVersion: 1,
      correlationId,
    });
    expect(await facade.getClassroomSeatState({ classroomGroupId: groupId, correlationId }))
      .toMatchObject({ classroomStatus: 'OPEN', classroomVersion: 2, availableSeats: 1 });
    expect(await facade.validateEnrollmentSelection({
      studentId: uuidv7(),
      courseId,
      classroomGroupId: groupId,
      subjectIds: [subjectWithCredits.subjectId, subjectWithoutCredits.subjectId],
      sortKey: 1,
      correlationId,
    })).toMatchObject({ isValid: true, availableSeats: 1, failure: null });
    await facade.releaseClassroomSeat({
      idempotencyKey: randomUUID(),
      enrollmentId: uuidv7(),
      classroomGroupId: groupId,
      expectedVersion: 2,
      correlationId,
    });
    expect(await facade.getClassroomSeatState({ classroomGroupId: groupId, correlationId }))
      .toMatchObject({ classroomStatus: 'OPEN', classroomVersion: 3, availableSeats: 2 });

    const labels = await facade.getLessonDisplayLabels({
      selections: [
        { classroomGroupId: groupId, subjectId: subjectWithCredits.subjectId },
        { classroomGroupId: groupId, subjectId: subjectWithCredits.subjectId },
      ],
      correlationId,
    });
    expect(labels.labels).toEqual([
      {
        classroomGroupId: groupId,
        subjectId: subjectWithCredits.subjectId,
        courseName: course.name,
        subjectName: 'Subject with credits',
        academicTerm: '2099.1',
        sortKey: 1,
      },
    ]);

    expect(subjectWithoutCredits.credits).toBeNull();
  });
});
