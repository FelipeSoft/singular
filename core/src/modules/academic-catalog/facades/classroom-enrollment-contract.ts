import type { TransactionContext } from '../../../shared/transaction-context';

export type ClassroomGroupStatus = 'OPEN' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELED';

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

export interface GetClassroomSeatStateInput {
  classroomGroupId: string;
  correlationId: string;
}

export interface GetClassroomSeatStateOutput {
  classroomStatus: ClassroomGroupStatus | null;
  classroomVersion: number | null;
  availableSeats: number | null;
}

export interface ReserveClassroomSeatInput {
  idempotencyKey: string;
  enrollmentId: string;
  classroomGroupId: string;
  expectedVersion: number;
  allowInProgress?: boolean;
  correlationId: string;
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
}

export type ReleaseClassroomSeatOutput = ReserveClassroomSeatOutput;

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

export interface AcademicCatalogClassroomEnrollmentContract {
  validateEnrollmentSelection(input: ValidateEnrollmentSelectionInput): Promise<ValidateEnrollmentSelectionOutput>;
  getClassroomSeatState(input: GetClassroomSeatStateInput): Promise<GetClassroomSeatStateOutput>;
  reserveClassroomSeat(input: ReserveClassroomSeatInput, transaction?: TransactionContext): Promise<ReserveClassroomSeatOutput>;
  releaseClassroomSeat(input: ReleaseClassroomSeatInput, transaction?: TransactionContext): Promise<ReleaseClassroomSeatOutput>;
  getTermMinimumRequirements(input: GetTermMinimumRequirementsInput): Promise<TermMinimumRequirementsOutput>;
}
