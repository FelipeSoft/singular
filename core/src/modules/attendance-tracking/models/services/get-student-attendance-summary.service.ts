import { HttpProblemError } from '../../../../shared/http/problem.js';
import { AcademicCatalogContract } from '../../../academic-catalog/facades/academic-catalog-contract.js';
import { ActiveStudentEnrollmentContract } from '../../../enrollments/facades/enrollments-contract.js';
import { LessonsContract } from '../../../lessons/facades/lessons-contract.js';
import { AttendanceQueryFacade } from '../../facades/attendance-query-facade.js';
import { AttendanceProps, AttendanceStatus } from '../domain/attendance.js';
import { AttendancePolicy } from '../domain/attendance-policy.js';
import { AttendanceRepository } from '../repositories/attendance-repository.js';

export interface MemberContactDto {
  memberId: string;
  fullName: string;
  email: string;
  phone: string | null;
}

export interface PeopleManagementContactsContract {
  getMemberContacts(input: {
    memberIds: string[];
    correlationId: string;
  }): Promise<{ contacts: MemberContactDto[] }>;
}

export interface GetStudentAttendanceSummaryInput {
  actorUserId: string;
  actorRole: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
  actorMemberId: string | null;
  correlationId: string;
  studentId?: string;
  classroomGroupId?: string;
  subjectId?: string;
  lessonId?: string;
  status?: AttendanceStatus;
  page: number;
  limit: number;
}

export interface StudentAttendanceSummaryItem {
  attendance: AttendanceProps;
  absenceJustificationId: string | null;
  student: MemberContactDto | null;
}

export interface GetStudentAttendanceSummaryOutput {
  items: StudentAttendanceSummaryItem[];
  summary: {
    totalLessons: number;
    presentCount: number;
    absentCount: number;
    partialAbsenceCount: number;
    excusedAbsenceCount: number;
    attendancePercentage: number;
    lowAttendanceRisk: boolean;
  };
  page: number;
  limit: number;
  total: number;
}

export class GetStudentAttendanceSummaryService {
  private readonly attendanceRepository: AttendanceRepository;
  private readonly attendanceQueryFacade: AttendanceQueryFacade;
  private readonly academicCatalogFacade: AcademicCatalogContract;
  private readonly enrollmentsFacade: ActiveStudentEnrollmentContract;
  private readonly lessonsFacade: LessonsContract;
  private readonly peopleManagementFacade: PeopleManagementContactsContract;

  public constructor(params: {
    attendanceRepository: AttendanceRepository;
    attendanceQueryFacade: AttendanceQueryFacade;
    academicCatalogFacade: AcademicCatalogContract;
    enrollmentsFacade: ActiveStudentEnrollmentContract;
    lessonsFacade: LessonsContract;
    peopleManagementFacade: PeopleManagementContactsContract;
  }) {
    this.attendanceRepository = params.attendanceRepository;
    this.attendanceQueryFacade = params.attendanceQueryFacade;
    this.academicCatalogFacade = params.academicCatalogFacade;
    this.enrollmentsFacade = params.enrollmentsFacade;
    this.lessonsFacade = params.lessonsFacade;
    this.peopleManagementFacade = params.peopleManagementFacade;
  }

  public async execute(
    input: GetStudentAttendanceSummaryInput,
  ): Promise<GetStudentAttendanceSummaryOutput> {
    let effectiveStudentId = input.studentId;
    let scopedLessonIds: string[] | undefined;

    if (input.actorRole === 'STUDENT') {
      if (!input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to view these attendance records.',
        );
      }
      if (input.studentId && input.studentId !== input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to view these attendance records.',
        );
      }
      effectiveStudentId = input.actorMemberId;

      if (input.classroomGroupId) {
        const enrollmentCheck = await this.enrollmentsFacade.validateActiveStudentEnrollment({
          studentId: effectiveStudentId,
          classroomGroupId: input.classroomGroupId,
          ...(input.subjectId === undefined ? {} : { subjectId: input.subjectId }),
          correlationId: input.correlationId,
        });
        if (!enrollmentCheck.hasActiveEnrollment) {
          throw new HttpProblemError(
            403,
            'FORBIDDEN',
            'Forbidden',
            'You do not have permission to view these attendance records.',
          );
        }
      }
    } else if (input.actorRole === 'TEACHER') {
      if (!input.actorMemberId) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to view these attendance records.',
        );
      }
      const scope = await this.academicCatalogFacade.validateTeacherScope({
        teacherId: input.actorMemberId,
        ...(input.classroomGroupId === undefined
          ? {}
          : { classroomGroupId: input.classroomGroupId }),
        ...(input.subjectId === undefined ? {} : { subjectId: input.subjectId }),
        correlationId: input.correlationId,
      });
      if (!scope.isAuthorized) {
        throw new HttpProblemError(
          403,
          'FORBIDDEN',
          'Forbidden',
          'You do not have permission to view these attendance records.',
        );
      }
    }

    if (input.classroomGroupId && input.subjectId) {
      const taught = await this.lessonsFacade.listTaughtLessonIdsForClassroomSubject({
        classroomGroupId: input.classroomGroupId,
        subjectId: input.subjectId,
        correlationId: input.correlationId,
      });
      scopedLessonIds = taught.lessonIds;
    }

    const thresholdOutput = await this.academicCatalogFacade.getAttendanceMinimumThreshold({
      ...(input.classroomGroupId === undefined
        ? {}
        : { classroomGroupId: input.classroomGroupId }),
      ...(input.subjectId === undefined ? {} : { subjectId: input.subjectId }),
      correlationId: input.correlationId,
    });

    const pageResult = await this.attendanceRepository.findPage({
      ...(effectiveStudentId === undefined ? {} : { memberId: effectiveStudentId }),
      ...(scopedLessonIds === undefined ? {} : { lessonIds: scopedLessonIds }),
      ...(input.lessonId === undefined ? {} : { lessonId: input.lessonId }),
      ...(input.status === undefined ? {} : { status: input.status }),
      page: input.page,
      limit: input.limit,
    });

    let breakdown;
    if (effectiveStudentId && scopedLessonIds) {
      breakdown = await this.attendanceQueryFacade.calculateAttendancePercentage({
        memberId: effectiveStudentId,
        lessonIds: scopedLessonIds,
        correlationId: input.correlationId,
      });
    } else {
      const allMatchingStatuses = await this.attendanceRepository.findStatusesByFilter({
        ...(effectiveStudentId === undefined ? {} : { memberId: effectiveStudentId }),
        ...(scopedLessonIds === undefined ? {} : { lessonIds: scopedLessonIds }),
        ...(input.lessonId === undefined ? {} : { lessonId: input.lessonId }),
        ...(input.status === undefined ? {} : { status: input.status }),
      });
      breakdown = AttendancePolicy.calculatePercentage(allMatchingStatuses);
    }

    const distinctMemberIds = Array.from(
      new Set(pageResult.items.map((item) => item.attendance.memberId)),
    );

    const contactByMemberId = new Map<string, MemberContactDto>();
    if (distinctMemberIds.length > 0) {
      const contacts = await this.peopleManagementFacade.getMemberContacts({
        memberIds: distinctMemberIds,
        correlationId: input.correlationId,
      });
      for (const contact of contacts.contacts) {
        contactByMemberId.set(contact.memberId, contact);
      }
    }

    const evaluatedLessons = breakdown.totalRecords - breakdown.pendingCount;

    return {
      items: pageResult.items.map((item) => ({
        attendance: item.attendance,
        absenceJustificationId: item.absenceJustificationId,
        student: contactByMemberId.get(item.attendance.memberId) ?? null,
      })),
      summary: {
        totalLessons: evaluatedLessons,
        presentCount: breakdown.presentCount,
        absentCount: breakdown.absentCount,
        partialAbsenceCount: breakdown.partialAbsenceCount,
        excusedAbsenceCount: breakdown.excusedAbsenceCount,
        attendancePercentage: breakdown.attendancePercentage,
        lowAttendanceRisk: AttendancePolicy.isBelowMinimum(
          breakdown.attendancePercentage,
          thresholdOutput.minimumAttendancePercentage,
        ),
      },
      page: input.page,
      limit: input.limit,
      total: pageResult.total,
    };
  }
}