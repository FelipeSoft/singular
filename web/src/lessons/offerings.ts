import { listAllClassroomGroups, listAllCourses } from '../api/academic-catalog'
import { listAllActiveTeachers } from '../api/people'
import { classroomLabel, formatScheduleSlot } from '../academic/labels'

/** Uma oferta (turma + disciplina + professor) em que se pode agendar aula. */
export interface LessonOffering {
  key: string
  classroomGroupId: string
  subjectId: string
  teacherId: string
  scheduleSlot: string
  courseName: string
  subjectName: string
  classroomName: string
  teacherName: string
  label: string
}

/**
 * Ofertas de turmas abertas ou em andamento. `TEACHER` só vê as próprias, porque o `POST /lessons`
 * exige que o professor seja o titular da oferta.
 */
export async function loadLessonOfferings(onlyTeacherId: string | null, signal: AbortSignal): Promise<LessonOffering[]> {
  const [courses, groups, teachers] = await Promise.all([
    listAllCourses(signal),
    listAllClassroomGroups(signal),
    onlyTeacherId ? Promise.resolve([]) : listAllActiveTeachers(signal),
  ])
  const courseById = new Map(courses.map((c) => [c.courseId, c]))
  const teacherName = new Map(teachers.map((t) => [t.memberId, t.fullName]))
  const out: LessonOffering[] = []
  for (const group of groups) {
    if (group.status !== 'OPEN' && group.status !== 'IN_PROGRESS') continue
    const course = courseById.get(group.courseId)
    for (const offering of group.offerings) {
      if (onlyTeacherId && offering.teacherId.toLowerCase() !== onlyTeacherId.toLowerCase()) continue
      const subjectName = course?.subjects.find((s) => s.subjectId === offering.subjectId)?.name ?? 'Disciplina'
      const courseName = course?.name ?? 'Curso'
      const classroomName = classroomLabel(group)
      const teacher = onlyTeacherId ? '' : teacherName.get(offering.teacherId) ?? 'Professor não encontrado'
      out.push({
        key: `${group.classroomGroupId}:${offering.subjectId}`,
        classroomGroupId: group.classroomGroupId,
        subjectId: offering.subjectId,
        teacherId: offering.teacherId,
        scheduleSlot: offering.scheduleSlot,
        courseName,
        subjectName,
        classroomName,
        teacherName: teacher,
        label: `${subjectName} — ${courseName}, ${classroomName}${teacher ? ` — ${teacher}` : ''} (${formatScheduleSlot(offering.scheduleSlot)})`,
      })
    }
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
}
