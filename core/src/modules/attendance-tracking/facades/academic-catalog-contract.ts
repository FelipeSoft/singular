export interface GetAttendanceMinimumThresholdInput {
  classroomGroupId?: string;
  subjectId?: string;
  correlationId: string;
}

export interface GetAttendanceMinimumThresholdOutput {
  minimumAttendancePercentage: number;
}

export interface ValidateTeacherScopeInput {
  teacherId: string;
  classroomGroupId?: string;
  subjectId?: string;
  correlationId: string;
}

export interface ValidateTeacherScopeOutput {
  hasAccess: boolean;
  allowedClassroomGroupIds: string[];
  allowedSubjectIds: string[];
}

export interface AcademicCatalogContract {
  getAttendanceMinimumThreshold(
    input: GetAttendanceMinimumThresholdInput,
  ): Promise<GetAttendanceMinimumThresholdOutput>;

  validateTeacherScope(
    input: ValidateTeacherScopeInput,
  ): Promise<ValidateTeacherScopeOutput>;
}