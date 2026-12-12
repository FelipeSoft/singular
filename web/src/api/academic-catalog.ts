import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'
import { paginated } from './pagination'

export const subjectSchema = z.object({
  subjectId: z.string(),
  courseId: z.string(),
  name: z.string(),
  workloadHours: z.number(),
  credits: z.number().nullable(),
  sortKey: z.number(),
  prerequisiteSubjectIds: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const courseSchema = z.object({
  courseId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  totalWorkloadHours: z.number(),
  status: z.string(),
  subjects: z.array(subjectSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type Course = z.infer<typeof courseSchema>
export type Subject = z.infer<typeof subjectSchema>

const classroomOfferingSchema = z.object({
  subjectId: z.string(),
  teacherId: z.string(),
  scheduleSlot: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const classroomGroupSchema = z.object({
  classroomGroupId: z.string(),
  courseId: z.string(),
  academicTerm: z.string(),
  sortKey: z.number(),
  maxCapacity: z.number(),
  enrolledCount: z.number(),
  availableSeats: z.number(),
  status: z.string(),
  version: z.number(),
  offerings: z.array(classroomOfferingSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type ClassroomGroup = z.infer<typeof classroomGroupSchema>
export type ClassroomOffering = z.infer<typeof classroomOfferingSchema>
export type CourseStatus = 'ACTIVE' | 'INACTIVE'
export type ClassroomGroupStatus = 'OPEN' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELED'

const coursePageSchema = paginated(courseSchema)
const classroomGroupPageSchema = paginated(classroomGroupSchema)

export interface ListCoursesQuery {
  page?: number
  limit?: number
  status?: string
  search?: string
}

export interface ListClassroomGroupsQuery {
  page?: number
  limit?: number
  status?: string
  courseId?: string
  academicTerm?: string
}

export async function listCourses(
  query: ListCoursesQuery,
  signal?: AbortSignal,
) {
  const { data } = await http.get('/courses', { params: query, signal })
  return parseResponse(coursePageSchema, data)
}

export async function listClassroomGroups(
  query: ListClassroomGroupsQuery,
  signal?: AbortSignal,
) {
  const { data } = await http.get('/classroom-groups', { params: query, signal })
  return parseResponse(classroomGroupPageSchema, data)
}

export async function listAllCourses(signal?: AbortSignal): Promise<Course[]> {
  const items: Course[] = []
  let page = 1
  for (;;) {
    const result = await listCourses({ page, limit: 100 }, signal)
    items.push(...result.data)
    if (page * result.meta.limit >= result.meta.total) return items
    page += 1
  }
}

export async function listAllClassroomGroups(signal?: AbortSignal): Promise<ClassroomGroup[]> {
  const items: ClassroomGroup[] = []
  let page = 1
  for (;;) {
    const result = await listClassroomGroups({ page, limit: 100 }, signal)
    items.push(...result.data)
    if (page * result.meta.limit >= result.meta.total) return items
    page += 1
  }
}

export async function getCourse(courseId: string, signal?: AbortSignal) {
  const { data } = await http.get(`/courses/${courseId}`, { signal })
  return parseResponse(courseSchema, data)
}

export async function getClassroomGroup(classroomGroupId: string, signal?: AbortSignal) {
  const { data } = await http.get(`/classroom-groups/${classroomGroupId}`, { signal })
  return parseResponse(classroomGroupSchema, data)
}

export interface CourseInput {
  name: string
  description: string | null
}

/** Registro de Cursos (COORDINATOR). */
export async function createCourse(input: CourseInput, idempotencyKey: string): Promise<void> {
  await http.post('/courses', input, withIdempotency(idempotencyKey))
}

export async function updateCourse(courseId: string, input: CourseInput, idempotencyKey: string): Promise<void> {
  await http.put(`/courses/${courseId}`, input, withIdempotency(idempotencyKey))
}

export async function changeCourseStatus(courseId: string, action: 'activate' | 'inactivate', idempotencyKey: string): Promise<void> {
  await http.patch(`/courses/${courseId}/${action}`, undefined, withIdempotency(idempotencyKey))
}

export interface SubjectInput {
  name: string
  workloadHours: number
  credits: number | null
  sortKey: number
  prerequisiteSubjectIds: string[]
}

/** Registro de Disciplinas: adiciona a disciplina à matriz do curso (COORDINATOR). */
export async function addCourseSubject(courseId: string, input: SubjectInput, idempotencyKey: string): Promise<void> {
  await http.post(`/courses/${courseId}/subjects`, input, withIdempotency(idempotencyKey))
}

export async function updateSubjectPrerequisites(
  courseId: string,
  subjectId: string,
  prerequisiteSubjectIds: string[],
  idempotencyKey: string,
): Promise<void> {
  await http.put(`/courses/${courseId}/subjects/${subjectId}/prerequisites`, { prerequisiteSubjectIds }, withIdempotency(idempotencyKey))
}

export async function removeCourseSubject(courseId: string, subjectId: string, idempotencyKey: string): Promise<void> {
  await http.delete(`/courses/${courseId}/subjects/${subjectId}`, withIdempotency(idempotencyKey))
}

export interface ClassroomGroupInput {
  courseId: string
  academicTerm: string
  sortKey: number
  maxCapacity: number
}

/** Turmas e Ofertas (COORDINATOR). */
export async function createClassroomGroup(input: ClassroomGroupInput, idempotencyKey: string): Promise<void> {
  await http.post('/classroom-groups', input, withIdempotency(idempotencyKey))
}

export interface OfferingInput {
  subjectId: string
  teacherId: string
  /** `SEG 08:00-10:00` (SEG, TER, QUA, QUI, SEX, SAB). */
  scheduleSlot: string
}

/** Oferta a disciplina na turma e aloca o professor. */
export async function offerClassroomSubject(classroomGroupId: string, input: OfferingInput, idempotencyKey: string): Promise<void> {
  await http.post(`/classroom-groups/${classroomGroupId}/offerings`, input, withIdempotency(idempotencyKey))
}

export async function assignOfferingTeacher(
  classroomGroupId: string,
  subjectId: string,
  teacherId: string,
  idempotencyKey: string,
): Promise<void> {
  await http.patch(`/classroom-groups/${classroomGroupId}/offerings/${subjectId}/teacher`, { teacherId }, withIdempotency(idempotencyKey))
}

export async function changeClassroomGroupStatus(
  classroomGroupId: string,
  action: 'start' | 'close' | 'cancel',
  idempotencyKey: string,
): Promise<void> {
  await http.patch(`/classroom-groups/${classroomGroupId}/${action}`, undefined, withIdempotency(idempotencyKey))
}
