import { z } from 'zod'
import { http, parseResponse } from './client'
import { paginated } from './pagination'

const subjectSchema = z.object({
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

const courseSchema = z.object({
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

const classroomOfferingSchema = z.object({
  subjectId: z.string(),
  teacherId: z.string(),
  scheduleSlot: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const classroomGroupSchema = z.object({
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

const coursePageSchema = paginated(courseSchema)
const classroomGroupPageSchema = paginated(classroomGroupSchema)

export async function listCourses(
  query: { page?: number; limit?: number; status?: string },
  signal?: AbortSignal,
) {
  const { data } = await http.get('/courses', { params: query, signal })
  return parseResponse(coursePageSchema, data)
}

export async function listClassroomGroups(
  query: { page?: number; limit?: number; status?: string },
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
