import { randomUUID } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AcademicCatalogFacade } from '../modules/academic-catalog/facades/academic-catalog-facade';
import { ClassroomGroup } from '../modules/academic-catalog/models/domain/classroom-group';
import { Course } from '../modules/academic-catalog/models/domain/course';
import { DrizzleORMClassroomGroupRepository } from '../modules/academic-catalog/models/repositories/drizzle-classroom-group-repository';
import { DrizzleORMCourseRepository } from '../modules/academic-catalog/models/repositories/drizzle-course-repository';
import { DrizzleORMSubjectRepository } from '../modules/academic-catalog/models/repositories/drizzle-subject-repository';
import { EnrollmentsFacade } from '../modules/enrollments/facades/enrollments-facade';
import { EnrollmentsQueryFacade } from '../modules/enrollments/facades/enrollments-query-facade';
import { Enrollment } from '../modules/enrollments/models/domain/enrollment';
import { DrizzleORMEnrollmentRepository } from '../modules/enrollments/models/repositories/drizzle-enrollment-repository';
import { EnrollmentCommandService } from '../modules/enrollments/models/services/enrollment-command.service';
import { RemoveEnrollmentSubjectService } from '../modules/enrollments/models/services/remove-enrollment-subject.service';
import { UpdateEnrollmentSubjectsService } from '../modules/enrollments/models/services/update-enrollment-subjects.service';
import { LessonsFacade } from '../modules/lessons/facades/lessons-facade';
import { Lesson } from '../modules/lessons/models/domain/lesson';
import { DrizzleORMLessonRepository } from '../modules/lessons/models/repositories/drizzle-lesson-repository';
import { Member } from '../modules/people-management/models/domain/member';
import { DrizzleORMMemberRepository } from '../modules/people-management/models/repositories/drizzle-member-repository';
import { PeopleManagementFacade } from '../modules/people-management/facades/people-management-facade';
import { createTestDatabase, type TestDatabase } from './test-database';
import { Attendance } from '../modules/attendance-tracking/models/domain/attendance';
import { DrizzleAbsenceJustificationRepository } from '../modules/attendance-tracking/models/repositories/drizzle-absence-justification-repository';
import { DrizzleAttendanceRepository } from '../modules/attendance-tracking/models/repositories/drizzle-attendance-repository';
import { AttendanceQueryFacade } from '../modules/attendance-tracking/facades/attendance-query-facade';
import { GetStudentAttendanceSummaryService } from '../modules/attendance-tracking/models/services/get-student-attendance-summary.service';

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);
const describeDb = hasTestDb ? describe : describe.skip;

describeDb('Attendance Tracking real module seams', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database?.dispose();
  });

  it('IT-FAC-25 and IT-FAC-27 use real Lessons, Enrollments, Academic Catalog, and People facades', async () => {
    const correlationId = uuidv7();
    const actorUserId = uuidv7();
    const actorId = uuidv7();
    const member = Member.create({
      userId: actorUserId,
      fullName: 'Real Student',
      cpf: '52998224725',
      cnpj: null,
      phoneCountryCode: '55',
      phoneAreaCode: '19',
      phoneNumber: '999998888',
      email: `student-${uuidv7()}@singular.test`,
      addressStreet: 'Rua Um',
      addressNumber: '1',
      addressComplement: null,
      addressNeighborhood: 'Centro',
      addressCity: 'Campinas',
      addressState: 'SP',
      addressZipCode: '13000000',
      addressCountry: 'Brasil',
      memberAffiliationTypes: ['STUDENT'],
    });
    const studentId = member.memberId;
    const courseRepository = new DrizzleORMCourseRepository(database.db);
    const classroomRepository = new DrizzleORMClassroomGroupRepository(database.db);
    const course = Course.create({ name: `Attendance seams ${uuidv7()}`, description: null });
    const subject = course.addSubject({
      name: 'Attendance subject',
      workloadHours: 60,
      credits: 3,
      sortKey: 1,
    });
    const courseKey = randomUUID();
    await courseRepository.create(course, courseKey, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: 'CourseCreated',
      actorId,
      correlationId,
      idempotencyKey: courseKey,
    });

    const classroom = ClassroomGroup.create({
      courseId: course.courseId,
      academicTerm: '2099.1',
      sortKey: 1,
      maxCapacity: 10,
    });
    const classroomKey = randomUUID();
    await classroomRepository.create(classroom, classroomKey, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: classroom.classroomGroupId,
      eventType: 'ClassroomGroupCreated',
      actorId,
      correlationId,
      idempotencyKey: classroomKey,
    });

    const enrollmentRepository = new DrizzleORMEnrollmentRepository(database.db);
    const enrollment = Enrollment.create({
      studentId,
      courseId: course.courseId,
      classroomGroupId: classroom.classroomGroupId,
      sortKey: 1,
      subjectIds: [subject.subjectId],
    });
    enrollment.activate();
    await enrollmentRepository.create(enrollment, {
      actorId,
      correlationId,
      idempotencyKey: randomUUID(),
      commandType: 'activate',
      primaryEvent: 'EnrollmentActivated',
    });

    const lessonRepository = new DrizzleORMLessonRepository(database.db);
    const lesson = Lesson.create({
      classroomGroupId: classroom.classroomGroupId,
      subjectId: subject.subjectId,
      memberId: uuidv7(),
      content: 'Completed attendance lesson',
      scheduledFor: '2099-12-20',
      startTime: '08:00',
      endTime: '09:00',
      lessonDurationMinutes: 60,
    });
    await lessonRepository.save(lesson, {
      eventType: 'LessonScheduled',
      previousStatus: null,
      newStatus: 'SCHEDULED',
      actorId,
      correlationId,
      idempotencyKey: randomUUID(),
    });
    lesson.teach('Completed attendance lesson', '2100-01-01');
    await lessonRepository.save(lesson, {
      eventType: 'LessonTaught',
      previousStatus: 'SCHEDULED',
      newStatus: 'TAUGHT',
      actorId,
      correlationId,
      idempotencyKey: randomUUID(),
    });

    const attendanceRepository = new DrizzleAttendanceRepository(database.db);
    const attendance = Attendance.create({ lessonId: lesson.lessonId, memberId: studentId });
    attendance.markAsPresent();
    await attendanceRepository.save(attendance);

    const memberRepository = new DrizzleORMMemberRepository(database.db);
    const memberKey = randomUUID();
    await memberRepository.create(member, memberKey, {
      eventType: 'MemberCreated',
      previousStatus: null,
      newStatus: 'ACTIVE',
      actorId,
      correlationId,
      idempotencyKey: memberKey,
    });

    const summaryService = new GetStudentAttendanceSummaryService({
      attendanceRepository,
      attendanceQueryFacade: new AttendanceQueryFacade(
        attendanceRepository,
        new DrizzleAbsenceJustificationRepository(database.db),
      ),
      academicCatalogFacade: new AcademicCatalogFacade(
        courseRepository,
        new DrizzleORMSubjectRepository(database.db),
        classroomRepository,
      ),
      enrollmentsFacade: new EnrollmentsFacade(enrollmentRepository),
      lessonsFacade: new LessonsFacade(lessonRepository),
      peopleManagementFacade: new PeopleManagementFacade(memberRepository),
    });

    const result = await summaryService.execute({
      actorUserId,
      actorRole: 'STUDENT',
      actorMemberId: studentId,
      classroomGroupId: classroom.classroomGroupId,
      subjectId: subject.subjectId,
      correlationId,
      page: 1,
      limit: 20,
    });

    expect(result.summary).toMatchObject({
      totalLessons: 1,
      presentCount: 1,
      attendancePercentage: 100,
    });
    expect(result.items[0]?.student).toMatchObject({
      memberId: studentId,
      fullName: 'Real Student',
    });
  });

  it('IT-FAC-30 enforces real term minimums without rewriting historical attendance', async () => {
    const actorId = uuidv7();
    const correlationId = uuidv7();
    const courseRepository = new DrizzleORMCourseRepository(database.db);
    const classroomRepository = new DrizzleORMClassroomGroupRepository(database.db);
    const course = Course.create({ name: `Historical attendance ${uuidv7()}`, description: null });
    const subject = course.addSubject({ name: 'Subject to remove', workloadHours: 60, sortKey: 1 });
    const retainedSubject = course.addSubject({ name: 'Retained subject', workloadHours: 45, sortKey: 1 });
    const courseKey = randomUUID();
    await courseRepository.create(course, courseKey, {
      aggregateType: 'COURSE',
      aggregateId: course.courseId,
      eventType: 'CourseCreated',
      actorId,
      correlationId,
      idempotencyKey: courseKey,
    });

    const classroomBase = ClassroomGroup.create({
      courseId: course.courseId,
      academicTerm: '2099.1',
      sortKey: 1,
      maxCapacity: 10,
    });
    const classroom = ClassroomGroup.with({
      ...classroomBase.toSnapshot(),
      minSubjectsPerTerm: 2,
    });
    const classroomKey = randomUUID();
    await classroomRepository.create(classroom, classroomKey, {
      aggregateType: 'CLASSROOM_GROUP',
      aggregateId: classroom.classroomGroupId,
      eventType: 'ClassroomGroupCreated',
      actorId,
      correlationId,
      idempotencyKey: classroomKey,
    });

    const enrollmentRepository = new DrizzleORMEnrollmentRepository(database.db);
    const enrollment = Enrollment.create({
      studentId: uuidv7(),
      courseId: course.courseId,
      classroomGroupId: classroom.classroomGroupId,
      sortKey: 1,
      subjectIds: [subject.subjectId, retainedSubject.subjectId],
    });
    const enrollmentKey = randomUUID();
    await enrollmentRepository.create(enrollment, {
      actorId,
      correlationId,
      idempotencyKey: enrollmentKey,
      commandType: 'create',
      primaryEvent: 'EnrollmentCreated',
    });

    const attendanceRepository = new DrizzleAttendanceRepository(database.db);
    const lessonId = uuidv7();
    await attendanceRepository.saveMany([
      Attendance.create({ lessonId, memberId: enrollment.studentId }),
    ]);
    const historicalRecords = await attendanceRepository.findByLessonId(lessonId);

    const updateSubjects = new UpdateEnrollmentSubjectsService(
      new EnrollmentCommandService(enrollmentRepository),
      new EnrollmentsQueryFacade(enrollmentRepository),
      new AcademicCatalogFacade(
        courseRepository,
        new DrizzleORMSubjectRepository(database.db),
        classroomRepository,
      ),
    );
    const removeSubject = new RemoveEnrollmentSubjectService(updateSubjects);
    const removal = {
      enrollmentId: enrollment.enrollmentId,
      actorId,
      correlationId,
      subjectId: subject.subjectId,
    };

    await expect(removeSubject.execute({ ...removal, idempotencyKey: randomUUID() }))
      .rejects.toMatchObject({ code: 'ENROLLMENT_SUBJECTS_VALIDATION_FAILED' });
    expect((await enrollmentRepository.findById(enrollment.enrollmentId))?.subjectIds)
      .toEqual([subject.subjectId, retainedSubject.subjectId]);
    expect(await attendanceRepository.findByLessonId(lessonId)).toEqual(historicalRecords);

    await classroomRepository.save(ClassroomGroup.with({
      ...classroom.toSnapshot(),
      minSubjectsPerTerm: 1,
    }));
    await removeSubject.execute({ ...removal, idempotencyKey: randomUUID() });
    expect((await enrollmentRepository.findById(enrollment.enrollmentId))?.subjectIds)
      .toEqual([retainedSubject.subjectId]);
    expect(await attendanceRepository.findByLessonId(lessonId)).toEqual(historicalRecords);
  });
});
