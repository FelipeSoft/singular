import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, CircleCheck, Layers, Play, Plus, UserRoundPen } from 'lucide-react'
import { z } from 'zod'
import {
  assignOfferingTeacher,
  changeClassroomGroupStatus,
  createClassroomGroup,
  getClassroomGroup,
  listAllCourses,
  listClassroomGroups,
  offerClassroomSubject,
  type ClassroomGroup,
  type ClassroomOffering,
  type Course,
  type ListClassroomGroupsQuery,
} from '../../api/academic-catalog'
import { ApiError, newIdempotencyKey } from '../../api/client'
import { listAllActiveTeachers } from '../../api/people'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { useLoad } from '../../api/useLoad'
import { Button } from '../../design-system/Button'
import { ConfirmDialog } from '../../design-system/ConfirmDialog'
import { Dialog } from '../../design-system/Dialog'
import { FilterBar } from '../../design-system/FilterBar'
import { IconButton } from '../../design-system/IconButton'
import { InfoBox } from '../../design-system/InfoBox'
import { MaintenancePanel } from '../../design-system/MaintenancePanel'
import { PageHeader } from '../../design-system/PageHeader'
import { Pagination } from '../../design-system/Pagination'
import { Select } from '../../design-system/Select'
import { EmptyState, ErrorState } from '../../design-system/States'
import { StatusBadge } from '../../design-system/StatusBadge'
import { Table, type Column } from '../../design-system/Table'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useToast } from '../../design-system/toast-context'
import { useCurrentUser } from '../../session/session-context'
import { CLASSROOM_STATUS_META, classroomLabel, formatScheduleSlot, readPage, statusMeta, WEEKDAYS } from '../labels'

const PAGE_SIZE = 20
const CLASSROOM_STATUSES = ['OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELED'] as const

type LifecycleAction = 'start' | 'close' | 'cancel'
const LIFECYCLE: Record<LifecycleAction, { title: string; confirm: string; description: string; tone: 'primary' | 'danger'; done: string }> = {
  start: {
    title: 'Iniciar aulas da turma',
    confirm: 'Iniciar',
    description: 'A turma passa para "Em andamento". É preciso ter ao menos uma disciplina ofertada com professor.',
    tone: 'primary',
    done: 'Turma em andamento.',
  },
  close: {
    title: 'Encerrar turma',
    confirm: 'Encerrar',
    description: 'A turma passa para "Encerrada" e não recebe novas ofertas nem matrículas.',
    tone: 'danger',
    done: 'Turma encerrada.',
  },
  cancel: {
    title: 'Cancelar turma',
    confirm: 'Cancelar turma',
    description: 'A turma passa para "Cancelada". Só turmas abertas, ainda sem aulas iniciadas, podem ser canceladas.',
    tone: 'danger',
    done: 'Turma cancelada.',
  },
}

const intField = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, message)
    .transform(Number)
    .refine((n) => n >= min && n <= max, `Use um valor entre ${min} e ${max}.`)

const classroomFormSchema = z.object({
  courseId: z.string().min(1, 'Selecione o curso.'),
  academicTerm: z.string().trim().min(1, 'Informe o período letivo (ex.: 2027/1).').max(40, 'Use no máximo 40 caracteres.'),
  sortKey: intField(1, 100, 'Informe o período em números.'),
  maxCapacity: intField(1, 5000, 'Informe a capacidade em números.'),
})

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const offeringFormSchema = z
  .object({
    subjectId: z.string().min(1, 'Selecione a disciplina.'),
    teacherId: z.string().min(1, 'Selecione o professor.'),
    day: z.string().min(1, 'Selecione o dia.'),
    start: z.string().regex(TIME, 'Informe o início.'),
    end: z.string().regex(TIME, 'Informe o término.'),
  })
  .refine((v) => v.end > v.start, { path: ['end'], message: 'O término precisa ser depois do início.' })

function readQuery(params: URLSearchParams): ListClassroomGroupsQuery {
  const status = params.get('situacao')
  const courseId = params.get('curso')
  return {
    page: readPage(params),
    limit: PAGE_SIZE,
    ...(status && (CLASSROOM_STATUSES as readonly string[]).includes(status) ? { status } : {}),
    ...(courseId ? { courseId } : {}),
  }
}

/** Turmas e Ofertas (spec 05 §5.5.4, "Anexar Disciplina ou Curso"): turma, oferta de disciplina e professor. */
export function OfferingsPage() {
  const user = useCurrentUser()
  const canEdit = user.role === 'COORDINATOR'
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const queryKey = JSON.stringify(readQuery(params))
  const [filters, setFilters] = useState({ courseId: params.get('curso') ?? '', status: params.get('situacao') ?? '' })

  const loadCourses = useCallback((signal: AbortSignal) => listAllCourses(signal), [])
  const courses = useLoad(loadCourses)
  const courseById = useMemo(() => new Map((courses.data ?? []).map((c) => [c.courseId, c])), [courses.data])

  const loadTeachers = useCallback((signal: AbortSignal) => listAllActiveTeachers(signal), [])
  const teachers = useLoad(loadTeachers)
  const teacherName = useMemo(() => new Map((teachers.data ?? []).map((t) => [t.memberId, t.fullName])), [teachers.data])

  const loadGroups = useCallback(
    (signal: AbortSignal) => listClassroomGroups(JSON.parse(queryKey) as ListClassroomGroupsQuery, signal),
    [queryKey],
  )
  const groups = useLoad(loadGroups)
  const page = groups.data ?? groups.last

  const [formOpen, setFormOpen] = useState(false)
  const [values, setValues] = useState({ courseId: '', academicTerm: '', sortKey: '1', maxCapacity: '40' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const idempotency = useIdempotencyKey()

  const [lifecycle, setLifecycle] = useState<{ group: ClassroomGroup; action: LifecycleAction; key: string } | null>(null)
  const [offeringsOf, setOfferingsOf] = useState<string | null>(null)

  const submit = async () => {
    const parsed = classroomFormSchema.safeParse(values)
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }
    setErrors({})
    setSubmitting(true)
    setFormError(null)
    try {
      await createClassroomGroup(parsed.data, idempotency.keyFor(parsed.data))
      idempotency.reset()
      toast.show('Turma criada. Agora oferte as disciplinas com professor e horário.')
      setFormOpen(false)
      groups.reload()
    } catch (caught) {
      setErrors(apiFieldErrors(caught, { academicTerm: 'Confira o período letivo.', sortKey: 'Confira o período.', maxCapacity: 'Confira a capacidade.' }))
      setFormError(caught instanceof ApiError ? caught.message : 'Ocorreu um erro inesperado.')
    } finally {
      setSubmitting(false)
    }
  }

  const columns: Column<ClassroomGroup>[] = [
    {
      key: 'course',
      header: 'Curso',
      render: (g) => <span className="font-semibold">{courseById.get(g.courseId)?.name ?? (courses.loading ? '…' : 'Curso não encontrado')}</span>,
    },
    { key: 'term', header: 'Turma', render: (g) => classroomLabel(g) },
    { key: 'seats', header: 'Vagas', render: (g) => `${g.enrolledCount} de ${g.maxCapacity} (${g.availableSeats} livres)` },
    { key: 'offerings', header: 'Disciplinas ofertadas', render: (g) => g.offerings.length },
    {
      key: 'status',
      header: 'Situação',
      render: (g) => <StatusBadge {...statusMeta(CLASSROOM_STATUS_META, g.status)} />,
    },
    {
      key: 'actions',
      header: 'Ações',
      className: 'text-right',
      render: (g) => (
        <div className="flex justify-end gap-1">
          <IconButton label={`Ver ofertas da ${classroomLabel(g)}`} onClick={() => setOfferingsOf(g.classroomGroupId)}>
            <Layers size={18} aria-hidden="true" />
          </IconButton>
          {canEdit && g.status === 'OPEN' && (
            <IconButton label="Iniciar aulas" onClick={() => setLifecycle({ group: g, action: 'start', key: newIdempotencyKey() })}>
              <Play size={18} aria-hidden="true" />
            </IconButton>
          )}
          {canEdit && g.status === 'IN_PROGRESS' && (
            <IconButton label="Encerrar turma" onClick={() => setLifecycle({ group: g, action: 'close', key: newIdempotencyKey() })}>
              <CircleCheck size={18} aria-hidden="true" />
            </IconButton>
          )}
          {canEdit && g.status === 'OPEN' && (
            <IconButton label="Cancelar turma" tone="danger" onClick={() => setLifecycle({ group: g, action: 'cancel', key: newIdempotencyKey() })}>
              <Ban size={18} aria-hidden="true" />
            </IconButton>
          )}
        </div>
      ),
    },
  ]

  const activeCourses = (courses.data ?? []).filter((c) => c.status === 'ACTIVE')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Estrutura Acadêmica"
        titleTo="/estrutura-academica"
        trail={['Turmas e Ofertas']}
        actions={
          canEdit && !formOpen ? (
            <Button
              icon={<Plus size={16} aria-hidden="true" />}
              onClick={() => {
                setValues({ courseId: params.get('curso') ?? '', academicTerm: '', sortKey: '1', maxCapacity: '40' })
                setErrors({})
                setFormError(null)
                setFormOpen(true)
              }}
            >
              Nova turma
            </Button>
          ) : undefined
        }
      />

      {canEdit && formOpen && (
        <MaintenancePanel
          mode="create"
          title="Nova turma"
          onSubmit={() => void submit()}
          onCancel={() => {
            setFormOpen(false)
            idempotency.reset()
          }}
          submitting={submitting}
          error={formError && <InfoBox tone="danger" role="alert">{formError}</InfoBox>}
        >
          <Select
            label="Curso"
            placeholder="Selecione"
            options={activeCourses.map((c) => ({ value: c.courseId, label: c.name }))}
            value={values.courseId}
            error={errors.courseId}
            onChange={(e) => setValues((v) => ({ ...v, courseId: e.target.value }))}
          />
          <TextField label="Período letivo" placeholder="2027/1" maxLength={40} value={values.academicTerm} error={errors.academicTerm}
            onChange={(e) => setValues((v) => ({ ...v, academicTerm: e.target.value }))} />
          <TextField label="Período do curso" hint="1 para a turma do primeiro período, e assim por diante." inputMode="numeric" value={values.sortKey} error={errors.sortKey}
            onChange={(e) => setValues((v) => ({ ...v, sortKey: e.target.value }))} />
          <TextField label="Capacidade (vagas)" inputMode="numeric" value={values.maxCapacity} error={errors.maxCapacity}
            onChange={(e) => setValues((v) => ({ ...v, maxCapacity: e.target.value }))} />
        </MaintenancePanel>
      )}

      <FilterBar
        onSubmit={() => {
          const next = new URLSearchParams()
          if (filters.courseId) next.set('curso', filters.courseId)
          if (filters.status) next.set('situacao', filters.status)
          setParams(next)
        }}
        onClear={() => {
          setFilters({ courseId: '', status: '' })
          setParams(new URLSearchParams())
        }}
      >
        <Select
          label="Curso"
          placeholder="Todos"
          options={(courses.data ?? []).map((c) => ({ value: c.courseId, label: c.name }))}
          value={filters.courseId}
          onChange={(e) => setFilters((f) => ({ ...f, courseId: e.target.value }))}
          className="min-w-64"
        />
        <Select
          label="Situação"
          placeholder="Todas"
          options={CLASSROOM_STATUSES.map((s) => ({ value: s, label: CLASSROOM_STATUS_META[s].label }))}
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
          className="min-w-44"
        />
      </FilterBar>

      {groups.error ? (
        <ErrorState message={groups.error.message} correlationId={groups.error.correlationId} onRetry={groups.reload} />
      ) : (
        <>
          <Table
            caption="Turmas"
            columns={columns}
            rows={page?.data ?? []}
            rowKey={(g) => g.classroomGroupId}
            loading={groups.loading && !page}
            empty={<EmptyState title="Nenhuma turma encontrada">{canEdit ? 'Crie a primeira em "Nova turma".' : 'Não há turmas para os filtros selecionados.'}</EmptyState>}
          />
          {page && (
            <Pagination
              meta={page.meta}
              onPageChange={(next) => {
                const p = new URLSearchParams(params)
                p.set('page', String(next))
                setParams(p)
              }}
            />
          )}
        </>
      )}

      {offeringsOf && (
        <OfferingsDialog
          classroomGroupId={offeringsOf}
          courseById={courseById}
          teachers={teachers.data ?? []}
          teacherName={teacherName}
          canEdit={canEdit}
          onClose={() => setOfferingsOf(null)}
          onChanged={groups.reload}
        />
      )}

      <ConfirmDialog
        open={lifecycle !== null}
        title={lifecycle ? LIFECYCLE[lifecycle.action].title : ''}
        description={lifecycle ? LIFECYCLE[lifecycle.action].description : undefined}
        confirmLabel={lifecycle ? LIFECYCLE[lifecycle.action].confirm : ''}
        tone={lifecycle ? LIFECYCLE[lifecycle.action].tone : 'primary'}
        onClose={() => setLifecycle(null)}
        onConfirm={async () => {
          if (!lifecycle) return
          try {
            await changeClassroomGroupStatus(lifecycle.group.classroomGroupId, lifecycle.action, lifecycle.key)
          } catch (caught) {
            if (caught instanceof ApiError && caught.status === 409) groups.reload()
            throw caught
          }
          toast.show(LIFECYCLE[lifecycle.action].done)
          setLifecycle(null)
          groups.reload()
        }}
      />
    </div>
  )
}

function OfferingsDialog({
  classroomGroupId,
  courseById,
  teachers,
  teacherName,
  canEdit,
  onClose,
  onChanged,
}: {
  classroomGroupId: string
  courseById: Map<string, Course>
  teachers: { memberId: string; fullName: string }[]
  teacherName: Map<string, string>
  canEdit: boolean
  onClose(): void
  onChanged(): void
}) {
  const toast = useToast()
  const load = useCallback((signal: AbortSignal) => getClassroomGroup(classroomGroupId, signal), [classroomGroupId])
  const group = useLoad(load)
  const current = group.data ?? group.last
  const course = current ? courseById.get(current.courseId) : undefined
  const subjectName = new Map((course?.subjects ?? []).map((s) => [s.subjectId, s.name]))
  const acceptsOfferings = current?.status === 'OPEN' || current?.status === 'IN_PROGRESS'

  const [values, setValues] = useState({ subjectId: '', teacherId: '', day: 'SEG', start: '', end: '' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const idempotency = useIdempotencyKey()
  const [reassign, setReassign] = useState<{ offering: ClassroomOffering; teacherId: string; key: string } | null>(null)

  const offeredIds = new Set((current?.offerings ?? []).map((o) => o.subjectId))
  const availableSubjects = [...(course?.subjects ?? [])]
    .filter((s) => !offeredIds.has(s.subjectId))
    .sort((a, b) => a.sortKey - b.sortKey || a.name.localeCompare(b.name))
  const teacherOptions = teachers.map((t) => ({ value: t.memberId, label: t.fullName }))

  const submit = async () => {
    const parsed = offeringFormSchema.safeParse(values)
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }
    setErrors({})
    const payload = {
      subjectId: parsed.data.subjectId,
      teacherId: parsed.data.teacherId,
      scheduleSlot: `${parsed.data.day} ${parsed.data.start}-${parsed.data.end}`,
    }
    setSubmitting(true)
    setFormError(null)
    try {
      await offerClassroomSubject(classroomGroupId, payload, idempotency.keyFor({ classroomGroupId, ...payload }))
      idempotency.reset()
      toast.show('Disciplina ofertada na turma.')
      setValues({ subjectId: '', teacherId: '', day: values.day, start: '', end: '' })
      group.reload()
      onChanged()
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : 'Ocorreu um erro inesperado.')
      if (caught instanceof ApiError && caught.status === 409) group.reload()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open
      title="Ofertas da turma"
      description={current ? `${course?.name ?? 'Curso'} • ${classroomLabel(current)}` : undefined}
      onClose={onClose}
      busy={submitting}
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}
    >
      <div className="flex max-h-[65svh] flex-col gap-5 overflow-y-auto pr-1">
        {group.error ? (
          <ErrorState message={group.error.message} correlationId={group.error.correlationId} onRetry={group.reload} />
        ) : !current ? (
          <p className="text-body text-text-muted">Carregando turma…</p>
        ) : (
          <>
            {current.offerings.length === 0 ? (
              <EmptyState title="Nenhuma disciplina ofertada">
                {canEdit ? 'Oferte a primeira disciplina abaixo.' : 'A coordenação ainda não ofertou disciplinas nesta turma.'}
              </EmptyState>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
                {current.offerings.map((o) => (
                  <li key={o.subjectId} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{subjectName.get(o.subjectId) ?? 'Disciplina não encontrada'}</p>
                      <p className="text-caption text-text-muted">
                        {teacherName.get(o.teacherId) ?? 'Professor não encontrado'} • {formatScheduleSlot(o.scheduleSlot)}
                      </p>
                    </div>
                    {canEdit && acceptsOfferings && (
                      <IconButton
                        label={`Trocar professor de ${subjectName.get(o.subjectId) ?? 'disciplina'}`}
                        onClick={() => setReassign({ offering: o, teacherId: o.teacherId, key: newIdempotencyKey() })}
                      >
                        <UserRoundPen size={18} aria-hidden="true" />
                      </IconButton>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {canEdit && acceptsOfferings && (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit()
                }}
                className="flex flex-col gap-4 rounded-card border border-border p-4"
              >
                <p className="text-body font-semibold">Ofertar disciplina</p>
                {formError && <InfoBox tone="danger" role="alert">{formError}</InfoBox>}
                {availableSubjects.length === 0 ? (
                  <p className="text-body text-text-muted">Todas as disciplinas do curso já estão ofertadas nesta turma.</p>
                ) : (
                  <>
                    <Select label="Disciplina" placeholder="Selecione" error={errors.subjectId} value={values.subjectId}
                      options={availableSubjects.map((s) => ({ value: s.subjectId, label: `${s.name} (${s.sortKey}º período)` }))}
                      onChange={(e) => setValues((v) => ({ ...v, subjectId: e.target.value }))} />
                    <Select label="Professor" placeholder={teacherOptions.length ? 'Selecione' : 'Nenhum professor ativo cadastrado'} error={errors.teacherId}
                      value={values.teacherId} options={teacherOptions}
                      onChange={(e) => setValues((v) => ({ ...v, teacherId: e.target.value }))} />
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Select label="Dia" options={WEEKDAYS} value={values.day} error={errors.day}
                        onChange={(e) => setValues((v) => ({ ...v, day: e.target.value }))} />
                      <TextField label="Início" type="time" value={values.start} error={errors.start}
                        onChange={(e) => setValues((v) => ({ ...v, start: e.target.value }))} />
                      <TextField label="Término" type="time" value={values.end} error={errors.end}
                        onChange={(e) => setValues((v) => ({ ...v, end: e.target.value }))} />
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" loading={submitting}>Ofertar</Button>
                    </div>
                  </>
                )}
              </form>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={reassign !== null}
        title="Trocar professor"
        description={reassign ? `Disciplina: ${subjectName.get(reassign.offering.subjectId) ?? ''}` : undefined}
        confirmLabel="Salvar"
        onClose={() => setReassign(null)}
        onConfirm={async () => {
          if (!reassign) return
          await assignOfferingTeacher(classroomGroupId, reassign.offering.subjectId, reassign.teacherId, reassign.key)
          toast.show('Professor da oferta atualizado.')
          setReassign(null)
          group.reload()
          onChanged()
        }}
      >
        {reassign && (
          <Select
            label="Professor"
            options={teacherOptions}
            value={reassign.teacherId}
            onChange={(e) => setReassign((r) => (r ? { ...r, teacherId: e.target.value, key: newIdempotencyKey() } : r))}
          />
        )}
      </ConfirmDialog>
    </Dialog>
  )
}
