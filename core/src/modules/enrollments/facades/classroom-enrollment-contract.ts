export interface HasActiveEnrollmentsForClassroomInput {
  classroomGroupId: string;
  subjectId?: string | null;
  correlationId: string;
}

export interface HasActiveEnrollmentsForClassroomOutput {
  hasActiveEnrollments: boolean;
  activeEnrollmentCount: number;
}

export interface HasActiveEnrollmentsForSubjectInput {
  courseId: string;
  subjectId: string;
  correlationId: string;
}

export interface HasActiveEnrollmentsForSubjectOutput {
  hasActiveEnrollments: boolean;
  activeEnrollmentCount: number;
}

export interface EnrollmentsClassroomContract {
  hasActiveEnrollmentsForClassroom(
    input: HasActiveEnrollmentsForClassroomInput,
  ): Promise<HasActiveEnrollmentsForClassroomOutput>;
  hasActiveEnrollmentsForSubject(
    input: HasActiveEnrollmentsForSubjectInput,
  ): Promise<HasActiveEnrollmentsForSubjectOutput>;
}