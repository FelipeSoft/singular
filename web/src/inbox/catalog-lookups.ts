import { listAllClassroomGroups, listAllCourses, type ClassroomGroup, type Course } from '../api/academic-catalog'
import { getLesson, type Lesson } from '../api/lessons'

/**
 * Nomes de curso, turma, disciplina e aula para as linhas da Caixa de Entrada. Carrega o catálogo
 * uma vez por página e as aulas sob demanda, para trocar UUIDs por nomes.
 */
export interface CatalogLookups {
  ensureCatalog(): Promise<void>
  ensureLessons(lessonIds: string[], signal?: AbortSignal): Promise<void>
  courseName(courseId: string): string
  groupLabel(classroomGroupId: string): string
  subjectName(subjectId: string): string
  lesson(lessonId: string): Lesson | undefined
}

export function createCatalogLookups(): CatalogLookups {
  let catalog: Promise<void> | null = null
  const courses = new Map<string, Course>()
  const groups = new Map<string, ClassroomGroup>()
  const subjects = new Map<string, string>()
  const lessons = new Map<string, Lesson>()

  return {
    ensureCatalog() {
      // Carga compartilhada entre chamadas: não usa o `signal` de quem pediu, senão o cancelamento
      // de uma tela (StrictMode, troca de aba) quebraria a promessa reaproveitada pelas próximas.
      catalog ??= Promise.all([listAllCourses(), listAllClassroomGroups()])
        .then(([courseList, groupList]) => {
          for (const course of courseList) {
            courses.set(course.courseId, course)
            for (const subject of course.subjects) subjects.set(subject.subjectId, subject.name)
          }
          for (const group of groupList) groups.set(group.classroomGroupId, group)
        })
        .catch((error: unknown) => {
          catalog = null
          throw error
        })
      return catalog
    },
    async ensureLessons(lessonIds, signal) {
      const missing = [...new Set(lessonIds)].filter((id) => !lessons.has(id))
      const loaded = await Promise.all(missing.map((id) => getLesson(id, signal).catch(() => null)))
      for (const lesson of loaded) if (lesson) lessons.set(lesson.lessonId, lesson)
    },
    courseName: (courseId) => courses.get(courseId)?.name ?? 'Curso não localizado',
    groupLabel: (classroomGroupId) => {
      const group = groups.get(classroomGroupId)
      return group ? `${group.academicTerm} · Turma ${group.sortKey}` : 'Turma não localizada'
    },
    subjectName: (subjectId) => subjects.get(subjectId) ?? 'Disciplina não localizada',
    lesson: (lessonId) => lessons.get(lessonId),
  }
}
