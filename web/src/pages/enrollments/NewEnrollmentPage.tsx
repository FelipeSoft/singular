import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, UserPlus } from 'lucide-react'
import { listAllClassroomGroups, listAllCourses, type ClassroomGroup, type Course } from '../../api/academic-catalog'
import { createEnrollment, type CreateEnrollmentInput } from '../../api/enrollments'
import { ApiError } from '../../api/client'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { InfoBox } from '../../design-system/InfoBox'
import { PageHeader } from '../../design-system/PageHeader'
import { Select } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { useToast } from '../../design-system/toast-context'
import { StudentLookup, type StudentOption } from './StudentLookup'

type FormData = { courses: Course[]; classroomGroups: ClassroomGroup[] }

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR', message: 'Não foi possível carregar as opções de matrícula.' })
}

/**
 * Traduz as entradas de `validation` do 422 ENROLLMENT_SUBJECTS_VALIDATION_FAILED
 * (`subjectIds.<id>.prerequisites.<id>`, `subjectIds.<id>.scheduleSlot`, ...) em frases
 * que apontam a disciplina e o motivo.
 */
function describeSelectionIssues(error: ApiError, nameOf: (subjectId: string) => string): string[] {
  const messages = error.validation.map(({ field }) => {
    const parts = field.split('.')
    if (parts[0] === 'subjectIds' && parts[1]) {
      const subject = nameOf(parts[1])
      if (parts[2] === 'prerequisites' && parts[3]) {
        return `${subject}: o aluno ainda não concluiu o pré-requisito ${nameOf(parts[3])}.`
      }
      if (parts[2] === 'scheduleSlot') return `${subject}: o horário coincide com outra disciplina escolhida.`
      if (parts[2] === 'offering') return `${subject}: a disciplina não é ofertada nesta turma.`
    }
    if (field === 'courseId.status') return 'O curso desta turma está inativo.'
    if (field === 'classroomGroupId.courseId') return 'A turma não pertence ao curso informado.'
    return null
  })
  return [...new Set(messages.filter((message): message is string => message !== null))]
}

function classroomLabel(group: ClassroomGroup, course: Course | undefined): string {
  return `${course?.name ?? 'Curso não localizado'} · ${group.academicTerm} · Turma ${group.sortKey} · ${group.availableSeats} vagas`
}

export function NewEnrollmentPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const idempotency = useIdempotencyKey()
  const [formData, setFormData] = useState<FormData | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [student, setStudent] = useState<StudentOption | null>(null)
  const [classroomGroupId, setClassroomGroupId] = useState('')
  const [subjectIds, setSubjectIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState<ApiError | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([listAllCourses(controller.signal), listAllClassroomGroups(controller.signal)])
      .then(([courses, groups]) => {
        const coursesById = new Map(courses.map((course) => [course.courseId, course]))
        setFormData({
          courses,
          classroomGroups: groups.filter((group) => {
            const course = coursesById.get(group.courseId)
            return (
              group.status === 'OPEN' &&
              group.availableSeats > 0 &&
              course?.status === 'ACTIVE' &&
              group.offerings.some((offering) =>
                course.subjects.some((subject) => subject.subjectId === offering.subjectId),
              )
            )
          }),
        })
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setLoadError(toApiError(error))
      })
    return () => controller.abort()
  }, [reloadToken])

  const coursesById = useMemo(() => new Map((formData?.courses ?? []).map((course) => [course.courseId, course])), [formData])
  const selectedGroup = formData?.classroomGroups.find((group) => group.classroomGroupId === classroomGroupId)
  const selectedCourse = selectedGroup ? coursesById.get(selectedGroup.courseId) : undefined
  const offeredSubjects =
    selectedGroup?.offerings.map((offering) => ({
      ...offering,
      subject: selectedCourse?.subjects.find((subject) => subject.subjectId === offering.subjectId),
    })) ?? []
  const optionsLoading = formData === null && loadError === null
  const subjectName = (subjectId: string) =>
    selectedCourse?.subjects.find((subject) => subject.subjectId === subjectId)?.name ?? 'Disciplina não localizada'
  const selectionIssues =
    submitError?.code === 'ENROLLMENT_SUBJECTS_VALIDATION_FAILED' ? describeSelectionIssues(submitError, subjectName) : []

  const retryLoad = () => {
    setLoadError(null)
    setFormData(null)
    setReloadToken((value) => value + 1)
  }

  const changeClassroomGroup = (nextId: string) => {
    setClassroomGroupId(nextId)
    setSubjectIds([])
    setValidationError(null)
    setSubmitError(null)
  }

  const toggleSubject = (subjectId: string, checked: boolean) => {
    setSubjectIds((current) =>
      checked ? [...current, subjectId] : current.filter((selectedId) => selectedId !== subjectId),
    )
    setValidationError(null)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitError(null)

    if (!student) {
      setValidationError('Selecione um aluno para continuar.')
      return
    }
    if (!selectedGroup) {
      setValidationError('Selecione uma turma com vagas disponíveis.')
      return
    }
    if (!subjectIds.length) {
      setValidationError('Selecione ao menos uma disciplina ofertada nesta turma.')
      return
    }

    const payload: CreateEnrollmentInput = {
      studentId: student.memberId,
      courseId: selectedGroup.courseId,
      classroomGroupId: selectedGroup.classroomGroupId,
      subjectIds: offeredSubjects.filter((offering) => subjectIds.includes(offering.subjectId)).map((offering) => offering.subjectId),
      sortKey: selectedGroup.sortKey,
    }

    setBusy(true)
    try {
      await createEnrollment(payload, idempotency.keyFor(payload))
      idempotency.reset()
      toast.show('Matrícula registrada como pendente de ativação.', 'success')
      navigate('/matriculas')
    } catch (error: unknown) {
      setSubmitError(
        error instanceof ApiError
          ? error
          : new ApiError({ status: 0, code: 'UNEXPECTED_ERROR', message: 'Não foi possível registrar a matrícula.' }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Matrículas" titleTo="/matriculas" trail={['Matricular Aluno']} />
      <InfoBox title="Como funciona">
        A matrícula será criada como pendente. Depois de revisar o registro, a secretaria ou a coordenação poderá ativá-la na lista.
      </InfoBox>

      {loadError ? (
        <ErrorState message={loadError.message} correlationId={loadError.retryable ? loadError.correlationId : null} onRetry={retryLoad} />
      ) : (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-6 rounded-card border border-border p-6">
          <StudentLookup value={student} onChange={(value) => {
            setStudent(value)
            setValidationError(null)
            setSubmitError(null)
          }} />

          <Select
            label="Turma"
            placeholder={optionsLoading ? 'Carregando turmas…' : 'Selecione uma turma'}
            value={classroomGroupId}
            disabled={optionsLoading || busy}
            onChange={(event) => changeClassroomGroup(event.target.value)}
            options={(formData?.classroomGroups ?? []).map((group) => ({
              value: group.classroomGroupId,
              label: classroomLabel(group, coursesById.get(group.courseId)),
            }))}
          />

          {selectedGroup && (
            <section aria-labelledby="subjects-title" className="flex flex-col gap-3">
              <div>
                <h2 id="subjects-title" className="text-section-title font-semibold">Disciplinas</h2>
                <p className="text-caption text-text-muted">
                  Curso: {selectedCourse?.name ?? 'Curso não localizado'} · Período {selectedGroup.academicTerm}
                </p>
              </div>
              {offeredSubjects.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {offeredSubjects.map((offering) => (
                    <label
                      key={offering.subjectId}
                      className="flex items-start gap-3 rounded-control border border-border p-3"
                    >
                      <input
                        type="checkbox"
                        checked={subjectIds.includes(offering.subjectId)}
                        disabled={!offering.subject || busy}
                        onChange={(event) => toggleSubject(offering.subjectId, event.target.checked)}
                        className="mt-1 accent-primary"
                      />
                      <span>
                        <span className="block text-body font-medium">
                          {offering.subject?.name ?? 'Disciplina não localizada'}
                        </span>
                        <span className="block text-caption text-text-muted">{offering.scheduleSlot}</span>
                        {offering.subject && offering.subject.prerequisiteSubjectIds.length > 0 && (
                          <span className="block text-caption text-text-muted">
                            Pré-requisito: {offering.subject.prerequisiteSubjectIds.map(subjectName).join(', ')}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <EmptyState title="Esta turma ainda não tem disciplinas ofertadas" />
              )}
            </section>
          )}

          {formData && formData.classroomGroups.length === 0 && (
            <EmptyState title="Não há turmas abertas com vagas disponíveis">
              Verifique as turmas na Estrutura Acadêmica antes de registrar novas matrículas.
            </EmptyState>
          )}

          {validationError && <p className="text-body text-danger" role="alert">{validationError}</p>}
          {submitError && (
            <ErrorState
              message={submitError.message}
              correlationId={submitError.retryable ? submitError.correlationId : null}
            >
              {selectionIssues.length > 0 && (
                <ul className="list-disc pl-5 text-left">
                  {selectionIssues.map((issue) => <li key={issue}>{issue}</li>)}
                </ul>
              )}
            </ErrorState>
          )}

          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-5">
            <Button type="button" variant="secondary" icon={<ArrowLeft size={16} aria-hidden="true" />} onClick={() => navigate('/matriculas')} disabled={busy}>
              Voltar às matrículas
            </Button>
            <Button
              type="submit"
              icon={<UserPlus size={16} aria-hidden="true" />}
              loading={busy}
              disabled={optionsLoading || !formData?.classroomGroups.length}
            >
              Registrar matrícula
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
