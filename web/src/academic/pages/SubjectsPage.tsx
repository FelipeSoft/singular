import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { z } from 'zod'
import {
  addCourseSubject,
  getCourse,
  listAllCourses,
  removeCourseSubject,
  updateSubjectPrerequisites,
  type Subject,
} from '../../api/academic-catalog'
import { ApiError, newIdempotencyKey } from '../../api/client'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { useLoad } from '../../api/useLoad'
import { Button } from '../../design-system/Button'
import { ConfirmDialog } from '../../design-system/ConfirmDialog'
import { IconButton } from '../../design-system/IconButton'
import { InfoBox } from '../../design-system/InfoBox'
import { MaintenancePanel } from '../../design-system/MaintenancePanel'
import { PageHeader } from '../../design-system/PageHeader'
import { Select } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useToast } from '../../design-system/toast-context'
import { useCurrentUser } from '../../session/session-context'
import { COURSE_STATUS_META, statusMeta } from '../labels'

const intField = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, `Informe ${label} em números inteiros.`)
    .transform(Number)
    .refine((n) => n >= min && n <= max, `Use um valor entre ${min} e ${max}.`)

const subjectFormSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome da disciplina.').max(200, 'Use no máximo 200 caracteres.'),
  workloadHours: intField('a carga horária', 1, 10000),
  credits: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d+$/.test(v), 'Informe os créditos em números inteiros ou deixe vazio.')
    .transform((v) => (v === '' ? null : Number(v))),
  sortKey: intField('o período', 1, 100),
  prerequisiteSubjectIds: z.array(z.string()),
})

const EMPTY_FORM = { name: '', workloadHours: '', credits: '', sortKey: '1', prerequisiteSubjectIds: [] as string[] }

/** Registro de Disciplinas (spec 05 §5.5.4): matriz curricular do curso escolhido. */
export function SubjectsPage() {
  const user = useCurrentUser()
  const canEdit = user.role === 'COORDINATOR'
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const courseId = params.get('curso') ?? ''

  const loadCourses = useCallback((signal: AbortSignal) => listAllCourses(signal), [])
  const courses = useLoad(loadCourses)

  const loadCourse = useCallback(
    (signal: AbortSignal) => (courseId ? getCourse(courseId, signal) : Promise.resolve(null)),
    [courseId],
  )
  const course = useLoad(loadCourse)
  const currentCourse = course.data ?? null

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Subject | null>(null)
  const [values, setValues] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const idempotency = useIdempotencyKey()
  const [removeTarget, setRemoveTarget] = useState<{ subject: Subject; key: string } | null>(null)

  const subjects = useMemo(
    () => [...(currentCourse?.subjects ?? [])].sort((a, b) => a.sortKey - b.sortKey || a.name.localeCompare(b.name)),
    [currentCourse],
  )
  const subjectName = useMemo(() => new Map(subjects.map((s) => [s.subjectId, s.name])), [subjects])

  const selectCourse = (id: string) => {
    setFormOpen(false)
    setEditing(null)
    const next = new URLSearchParams()
    if (id) next.set('curso', id)
    setParams(next)
  }

  const openCreate = () => {
    setEditing(null)
    const nextPeriod = subjects.length ? Math.max(...subjects.map((s) => s.sortKey)) : 1
    setValues({ ...EMPTY_FORM, sortKey: String(nextPeriod) })
    setErrors({})
    setFormError(null)
    setFormOpen(true)
  }

  const openEdit = (subject: Subject) => {
    setEditing(subject)
    setValues({
      name: subject.name,
      workloadHours: String(subject.workloadHours),
      credits: subject.credits === null ? '' : String(subject.credits),
      sortKey: String(subject.sortKey),
      prerequisiteSubjectIds: subject.prerequisiteSubjectIds,
    })
    setErrors({})
    setFormError(null)
    setFormOpen(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
    idempotency.reset()
  }

  const submit = async () => {
    if (!currentCourse) return
    setFormError(null)
    try {
      setSubmitting(true)
      if (editing) {
        const ids = values.prerequisiteSubjectIds
        await updateSubjectPrerequisites(
          currentCourse.courseId,
          editing.subjectId,
          ids,
          idempotency.keyFor({ id: editing.subjectId, ids }),
        )
        toast.show('Pré-requisitos atualizados.')
      } else {
        const parsed = subjectFormSchema.safeParse(values)
        if (!parsed.success) {
          setErrors(zodFieldErrors(parsed.error))
          return
        }
        await addCourseSubject(currentCourse.courseId, parsed.data, idempotency.keyFor({ courseId: currentCourse.courseId, ...parsed.data }))
        toast.show('Disciplina adicionada à matriz.')
      }
      closeForm()
      course.reload()
    } catch (caught) {
      setErrors(apiFieldErrors(caught, { name: 'Confira o nome.', workloadHours: 'Confira a carga horária.', sortKey: 'Confira o período.', credits: 'Confira os créditos.' }))
      setFormError(caught instanceof ApiError ? caught.message : 'Ocorreu um erro inesperado.')
      if (caught instanceof ApiError && caught.status === 409) course.reload()
    } finally {
      setSubmitting(false)
    }
  }

  const togglePrerequisite = (id: string) =>
    setValues((v) => ({
      ...v,
      prerequisiteSubjectIds: v.prerequisiteSubjectIds.includes(id)
        ? v.prerequisiteSubjectIds.filter((x) => x !== id)
        : [...v.prerequisiteSubjectIds, id],
    }))

  const prerequisiteOptions = subjects.filter((s) => s.subjectId !== editing?.subjectId)

  const columns: Column<Subject>[] = [
    { key: 'period', header: 'Período', render: (s) => `${s.sortKey}º` },
    { key: 'name', header: 'Disciplina', render: (s) => <span className="font-semibold">{s.name}</span> },
    { key: 'workload', header: 'Carga horária', render: (s) => `${s.workloadHours} h` },
    { key: 'credits', header: 'Créditos', render: (s) => s.credits ?? '—' },
    {
      key: 'prereq',
      header: 'Pré-requisitos',
      render: (s) =>
        s.prerequisiteSubjectIds.length === 0 ? (
          <span className="text-text-muted">Nenhum</span>
        ) : (
          s.prerequisiteSubjectIds.map((id) => subjectName.get(id) ?? 'Disciplina removida').join(', ')
        ),
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            header: 'Ações',
            className: 'text-right',
            render: (s: Subject) => (
              <div className="flex justify-end gap-1">
                <IconButton label={`Editar pré-requisitos de ${s.name}`} onClick={() => openEdit(s)}>
                  <Pencil size={18} aria-hidden="true" />
                </IconButton>
                <IconButton label={`Remover ${s.name}`} tone="danger" onClick={() => setRemoveTarget({ subject: s, key: newIdempotencyKey() })}>
                  <Trash2 size={18} aria-hidden="true" />
                </IconButton>
              </div>
            ),
          },
        ]
      : []),
  ]

  const courseOptions = (courses.data ?? []).map((c) => ({
    value: c.courseId,
    label: c.status === 'ACTIVE' ? c.name : `${c.name} (inativo)`,
  }))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Estrutura Acadêmica"
        titleTo="/estrutura-academica"
        trail={['Registro de Disciplinas']}
        actions={
          canEdit && currentCourse && !formOpen ? (
            <Button icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
              Nova disciplina
            </Button>
          ) : undefined
        }
      />

      <section className="flex flex-col gap-4 rounded-card border border-border p-5">
        {courses.error ? (
          <ErrorState message={courses.error.message} correlationId={courses.error.correlationId} onRetry={courses.reload} />
        ) : (
          <Select
            label="Curso"
            placeholder={courses.loading ? 'Carregando cursos…' : 'Selecione um curso'}
            options={courseOptions}
            value={courseId}
            disabled={courses.loading}
            onChange={(event) => selectCourse(event.target.value)}
            className="max-w-xl"
          />
        )}
        {currentCourse && (
          <div className="flex flex-wrap items-center gap-3 text-body text-text-muted">
            <StatusBadge {...statusMeta(COURSE_STATUS_META, currentCourse.status)} />
            <span>{subjects.length} disciplina(s)</span>
            <span>•</span>
            <span>Carga horária total: {currentCourse.totalWorkloadHours} h</span>
          </div>
        )}
      </section>

      {canEdit && formOpen && currentCourse && (
        <MaintenancePanel
          mode={editing ? 'edit' : 'create'}
          onSubmit={() => void submit()}
          onCancel={closeForm}
          submitting={submitting}
          error={
            <>
              {editing && (
                <InfoBox title="Só os pré-requisitos podem mudar">
                  Para trocar nome, carga horária ou período, remova a disciplina e adicione de novo (enquanto ela não estiver em uso).
                </InfoBox>
              )}
              {formError && <InfoBox tone="danger" role="alert">{formError}</InfoBox>}
            </>
          }
        >
          <TextField label="Nome da disciplina" value={values.name} readOnly={!!editing} maxLength={200} error={errors.name}
            onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))} />
          <TextField label="Carga horária (horas)" inputMode="numeric" value={values.workloadHours} readOnly={!!editing} error={errors.workloadHours}
            onChange={(e) => setValues((v) => ({ ...v, workloadHours: e.target.value }))} />
          <TextField label="Créditos (opcional)" inputMode="numeric" value={values.credits} readOnly={!!editing} error={errors.credits}
            onChange={(e) => setValues((v) => ({ ...v, credits: e.target.value }))} />
          <TextField label="Período" hint="Em que período do curso a disciplina é cursada (1, 2, 3…)." inputMode="numeric" value={values.sortKey} readOnly={!!editing} error={errors.sortKey}
            onChange={(e) => setValues((v) => ({ ...v, sortKey: e.target.value }))} />
          <fieldset className="flex flex-col gap-2 sm:col-span-2 xl:col-span-3">
            <legend className="mb-1.5 text-label font-medium text-text-muted">Pré-requisitos</legend>
            {prerequisiteOptions.length === 0 ? (
              <p className="text-body text-text-muted">Nenhuma outra disciplina neste curso ainda.</p>
            ) : (
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {prerequisiteOptions.map((s) => (
                  <label key={s.subjectId} className="flex items-center gap-2 text-body">
                    <input
                      type="checkbox"
                      className="size-4 accent-current"
                      checked={values.prerequisiteSubjectIds.includes(s.subjectId)}
                      onChange={() => togglePrerequisite(s.subjectId)}
                    />
                    {s.name} <span className="text-text-muted">({s.sortKey}º período)</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        </MaintenancePanel>
      )}

      {!courseId ? (
        <EmptyState title="Selecione um curso">A matriz curricular aparece aqui.</EmptyState>
      ) : course.error ? (
        <ErrorState message={course.error.message} correlationId={course.error.correlationId} onRetry={course.reload} />
      ) : (
        <Table
          caption="Disciplinas do curso"
          columns={columns}
          rows={subjects}
          rowKey={(s) => s.subjectId}
          loading={course.loading && !currentCourse}
          empty={<EmptyState title="Nenhuma disciplina na matriz">{canEdit ? 'Adicione a primeira em "Nova disciplina".' : 'Este curso ainda não tem disciplinas.'}</EmptyState>}
        />
      )}

      <ConfirmDialog
        open={removeTarget !== null}
        title="Remover disciplina"
        description={`"${removeTarget?.subject.name ?? ''}" sai da matriz do curso. Disciplinas em uso por turmas ou matrículas não podem ser removidas.`}
        confirmLabel="Remover"
        tone="danger"
        onClose={() => setRemoveTarget(null)}
        onConfirm={async () => {
          if (!removeTarget || !currentCourse) return
          await removeCourseSubject(currentCourse.courseId, removeTarget.subject.subjectId, removeTarget.key)
          toast.show('Disciplina removida da matriz.')
          setRemoveTarget(null)
          course.reload()
        }}
      />
    </div>
  )
}
