import type { TransactionContext } from '../../../shared/transaction-context';
import type {
  ClassroomGroupProps,
  ClassroomGroupStatus,
} from '../models/domain/classroom-group';

export interface ValidateEnrollmentSelectionInput {
  studentId: string;
  courseId: string;
  classroomGroupId: string;
  subjectIds: string[];
  existingSubjectIds?: string[];
  completedSubjectIds?: string[];
  sortKey: number;
  correlationId: string;
}

export interface ValidateEnrollmentSelectionOutput {
  isValid: boolean;
  availableSeats: number;
  classroomVersion: number;
  failure: 'COURSE_NOT_FOUND' | 'CLASSROOM_GROUP_NOT_FOUND' | 'UNAVAILABLE' | 'INVALID_SUBJECTS' | null;
  reasons: string[];
  /** Mesmos motivos de `reasons`, com o campo afetado (ex.: `subjectIds.<id>.prerequisites.<id>`). */
  issues?: Array<{ field: string; message: string }>;
}

export interface ReserveClassroomSeatInput {
  idempotencyKey: string;
  enrollmentId: string;
  classroomGroupId: string;
  expectedVersion: number;
  allowInProgress?: boolean;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ReserveClassroomSeatOutput {
  classroomGroupId: string;
  enrolledCount: number;
  availableSeats: number;
  classroomVersion: number;
}

export interface ReleaseClassroomSeatInput {
  idempotencyKey: string;
  enrollmentId: string;
  classroomGroupId: string;
  expectedVersion?: number;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ReleaseClassroomSeatOutput {
  classroomGroupId: string;
  enrolledCount: number;
  availableSeats: number;
  classroomVersion: number;
}

export interface GetTermMinimumRequirementsInput {
  courseId: string;
  classroomGroupId: string;
  sortKey: number;
  correlationId: string;
}

export interface TermMinimumRequirementsOutput {
  minSubjects: number | null;
  minCredits: number | null;
  creditsBySubjectId: Record<string, number> | null;
}

export interface GetClassroomSeatStateInput {
  classroomGroupId: string;
  correlationId: string;
}

export interface GetClassroomSeatStateOutput {
  classroomStatus: ClassroomGroupStatus | null;
  classroomVersion: number | null;
  availableSeats: number | null;
}

export interface ValidateClassroomAndSubjectForLessonInput {
  classroomGroupId: string;
  subjectId: string;
  teacherId?: string | null;
  lessonDate?: Date | null;
  correlationId: string;
}

export interface ValidateClassroomAndSubjectForLessonOutput {
  isValid: boolean;
  classroomStatus: string | null;
  isTeacherAssigned: boolean;
  assignedTeacherId: string | null;
  reasons: string[];
}

export interface GetAttendanceMinimumThresholdInput {
  subjectId?: string | null;
  courseId?: string | null;
  classroomGroupId?: string | null;
  correlationId: string;
}

export type AttendanceThresholdScope = 'SUBJECT' | 'COURSE' | 'DEFAULT';

export interface AttendanceMinimumThresholdOutput {
  minimumAttendancePercentage: number;
  sourceScope: AttendanceThresholdScope;
  notes?: string | null;
}

export interface ValidateTeacherScopeInput {
  teacherId: string;
  classroomGroupId?: string | null;
  subjectId?: string | null;
  classroomGroupIds?: string[];
  subjectIds?: string[];
  correlationId: string;
}

export interface ValidateTeacherScopeOutput {
  isAuthorized: boolean;
  allowedClassroomGroupIds: string[];
  allowedSubjectIds: string[];
  reason: string | null;
}

export interface GetClassroomOccupancyForReportInput {
  courseId?: string | null;
  academicTerm?: string | null;
  statuses?: ClassroomGroupStatus[];
  offset: number;
  limit: number;
  correlationId: string;
}

export interface GetClassroomOccupancyForReportOutput {
  classroomGroups: ClassroomGroupProps[];
  totalCount: number;
}

export interface LessonDisplayLabelInput {
  classroomGroupId: string;
  subjectId: string;
}

export interface GetLessonDisplayLabelsInput {
  selections: LessonDisplayLabelInput[];
  correlationId: string;
}

export interface LessonDisplayLabel extends LessonDisplayLabelInput {
  courseName: string | null;
  subjectName: string | null;
  academicTerm: string | null;
  sortKey: number | null;
}

export interface GetLessonDisplayLabelsOutput {
  labels: LessonDisplayLabel[];
}

export interface AcademicCatalogContract {
  validateEnrollmentSelection(
    input: ValidateEnrollmentSelectionInput,
  ): Promise<ValidateEnrollmentSelectionOutput>;
  getClassroomSeatState(input: GetClassroomSeatStateInput): Promise<GetClassroomSeatStateOutput>;
  reserveClassroomSeat(input: ReserveClassroomSeatInput): Promise<ReserveClassroomSeatOutput>;
  releaseClassroomSeat(input: ReleaseClassroomSeatInput): Promise<ReleaseClassroomSeatOutput>;
  getTermMinimumRequirements(
    input: GetTermMinimumRequirementsInput,
  ): Promise<TermMinimumRequirementsOutput>;
  validateClassroomAndSubjectForLesson(
    input: ValidateClassroomAndSubjectForLessonInput,
  ): Promise<ValidateClassroomAndSubjectForLessonOutput>;
  getAttendanceMinimumThreshold(
    input: GetAttendanceMinimumThresholdInput,
  ): Promise<AttendanceMinimumThresholdOutput>;
  validateTeacherScope(input: ValidateTeacherScopeInput): Promise<ValidateTeacherScopeOutput>;
  getClassroomOccupancyForReport(
    input: GetClassroomOccupancyForReportInput,
  ): Promise<GetClassroomOccupancyForReportOutput>;
  getLessonDisplayLabels(
    input: GetLessonDisplayLabelsInput,
  ): Promise<GetLessonDisplayLabelsOutput>;
}