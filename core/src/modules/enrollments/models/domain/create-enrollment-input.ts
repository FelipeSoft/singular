export interface CreateEnrollmentInput {
  studentId: string;
  courseId: string;
  classroomGroupId: string;
  subjectIds: string[];
  sortKey: number;
}
