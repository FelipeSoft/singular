import type { PaginatedResponse } from '../../../shared/http/pagination';
import type { ClassroomGroupProps, ClassroomSubjectOfferingProps } from '../models/domain/classroom-group';
import type { CourseProps } from '../models/domain/course';
import type { SubjectProps } from '../models/domain/subject';
import type {
  CourseMatrixOutput,
  CreateCourseOutput,
  GetCourseOutput,
  ListedCourse,
  ListCoursesOutput,
  ListClassroomGroupsOutput,
  GetClassroomGroupOutput,
} from '../models/services';

export interface SubjectResponse {
  subjectId: string;
  courseId: string;
  name: string;
  workloadHours: number;
  credits: number | null;
  sortKey: number;
  prerequisiteSubjectIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CourseResponse {
  courseId: string;
  name: string;
  description: string | null;
  totalWorkloadHours: number;
  status: string;
  subjects: SubjectResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface ClassroomOfferingResponse {
  subjectId: string;
  teacherId: string;
  scheduleSlot: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClassroomGroupResponse {
  classroomGroupId: string;
  courseId: string;
  academicTerm: string;
  sortKey: number;
  maxCapacity: number;
  enrolledCount: number;
  availableSeats: number;
  status: string;
  version: number;
  offerings: ClassroomOfferingResponse[];
  createdAt: string;
  updatedAt: string;
}

const toSubjectResponse = (subject: SubjectProps): SubjectResponse => ({
  subjectId: subject.subjectId,
  courseId: subject.courseId,
  name: subject.name,
  workloadHours: subject.workloadHours,
  credits: subject.credits ?? null,
  sortKey: subject.sortKey,
  prerequisiteSubjectIds: [...subject.prerequisiteSubjectIds],
  createdAt: subject.createdAt.toISOString(),
  updatedAt: subject.updatedAt.toISOString(),
});

const toCourseFromSnapshot = (
  snap: CourseProps,
  totalWorkloadHours?: number,
): CourseResponse => {
  const computedWorkload =
    totalWorkloadHours ?? snap.subjects.reduce((acc, s) => acc + s.workloadHours, 0);
  return {
    courseId: snap.courseId,
    name: snap.name,
    description: snap.description,
    totalWorkloadHours: computedWorkload,
    status: snap.status,
    subjects: snap.subjects.map(toSubjectResponse),
    createdAt: snap.createdAt.toISOString(),
    updatedAt: snap.updatedAt.toISOString(),
  };
};

const toOfferingResponse = (
  offering: ClassroomSubjectOfferingProps,
): ClassroomOfferingResponse => ({
  subjectId: offering.subjectId,
  teacherId: offering.teacherId,
  scheduleSlot: offering.scheduleSlot,
  createdAt: offering.createdAt.toISOString(),
  updatedAt: offering.updatedAt.toISOString(),
});

export const toClassroomGroupResponse = (
  group: ClassroomGroupProps,
): ClassroomGroupResponse => ({
  classroomGroupId: group.classroomGroupId,
  courseId: group.courseId,
  academicTerm: group.academicTerm,
  sortKey: group.sortKey,
  maxCapacity: group.maxCapacity,
  enrolledCount: group.enrolledCount,
  availableSeats: Math.max(0, group.maxCapacity - group.enrolledCount),
  status: group.status,
  version: group.version,
  offerings: group.offerings.map(toOfferingResponse),
  createdAt: group.createdAt.toISOString(),
  updatedAt: group.updatedAt.toISOString(),
});

export const toCreatedCourseResponse = (out: CreateCourseOutput): CourseResponse => ({
  courseId: out.courseId,
  name: out.name,
  description: out.description,
  totalWorkloadHours: out.totalWorkloadHours,
  status: out.status,
  subjects: out.subjects.map(toSubjectResponse),
  createdAt: out.createdAt.toISOString(),
  updatedAt: out.updatedAt.toISOString(),
});

export const toCourseDetailResponse = (out: GetCourseOutput): CourseResponse =>
  toCourseFromSnapshot(out, out.totalWorkloadHours);

export const toCourseListResponse = (
  out: ListCoursesOutput,
): PaginatedResponse<CourseResponse> => ({
  data: out.items.map((item: ListedCourse) => toCourseFromSnapshot(item, item.totalWorkloadHours)),
  meta: { page: out.page, limit: out.limit, total: out.total },
});

export const toCourseMatrixResponse = (out: CourseMatrixOutput): {
  courseId: string;
  totalWorkloadHours: number;
  subjects: SubjectResponse[];
} => ({
  courseId: out.courseId,
  totalWorkloadHours: out.totalWorkloadHours,
  subjects: out.subjects.map(toSubjectResponse),
});

export const toClassroomGroupDetailResponse = (
  out: GetClassroomGroupOutput,
): ClassroomGroupResponse => toClassroomGroupResponse(out.classroomGroup);

export const toClassroomGroupListResponse = (
  out: ListClassroomGroupsOutput,
): PaginatedResponse<ClassroomGroupResponse> => ({
  data: out.items.map(toClassroomGroupResponse),
  meta: { page: out.page, limit: out.limit, total: out.total },
});