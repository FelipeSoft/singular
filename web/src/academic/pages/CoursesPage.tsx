import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ListTree, Pencil, Plus, Power, PowerOff } from 'lucide-react'
import { z } from 'zod'
import { changeCourseStatus, createCourse, listCourses, updateCourse, type Course, type ListCoursesQuery } from '../../api/academic-catalog'
import { ApiError, newIdempotencyKey } from '../../api/client'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { useLoad } from '../../api/useLoad'
import { Button } from '../../design-system/Button'
import { ConfirmDialog } from '../../design-system/ConfirmDialog'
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
import { Textarea } from '../../design-system/Textarea'
import { apiFieldErrors, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useToast } from '../../design-system/toast-context'
import { useCurrentUser } from '../../session/session-context'
import { COURSE_STATUS_META, readPage, statusMeta } from '../labels'

const PAGE_SIZE = 20

const courseFormSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do curso.').max(200, 'Use no máximo 200 caracteres.'),
  description: z.string().trim().max(2000, 'Use no máximo 2000 caracteres.'),
})

function readQuery(params: URLSearchParams): ListCoursesQuery {
  const status = params.get('situacao')
  const search = params.get('busca')?.trim()
  return {
    page: readPage(params),
    limit: PAGE_SIZE,
    ...(status === 'ACTIVE' || status === 'INACTIVE' ? { status } : {}),
    ...(search ? { search } : {}),
  }
}

/** Registro de Cursos (spec 05 §5.5.4). Formulário só para `COORDINATOR`. */
export function CoursesPage() {
  const user = useCurrentUser()
  const canEdit = user.role === 'COORDINATOR'
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const queryKey = JSON.stringify(readQuery(params))
  const [filters, setFilters] = useState({ search: params.get('busca') ?? '', status: params.get('situacao') ?? '' })

  const load = useCallback((signal: AbortSignal) => listCourses(JSON.parse(queryKey) as ListCoursesQuery, signal), [queryKey])
  const { data, last, loading, error, reload } = useLoad(load)
  const page = data ?? last

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Course | null>(null)
  const [values, setValues] = useState({ name: '', description: '' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const idempotency = useIdempotencyKey()
  const [statusTarget, setStatusTarget] = useState<{ course: Course; key: string } | null>(null)

  const openCreate = () => {
    setEditing(null)
    setValues({ name: '', description: '' })
    setErrors({})
    setFormError(null)
    setFormOpen(true)
  }

  const openEdit = (course: Course) => {
    setEditing(course)
    setValues({ name: course.name, description: course.description ?? '' })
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
    const parsed = courseFormSchema.safeParse(values)
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error))
      return
    }
    const payload = { name: parsed.data.name, description: parsed.data.description || null }
    setSubmitting(true)
    setFormError(null)
    try {
      if (editing) {
        await updateCourse(editing.courseId, payload, idempotency.keyFor({ id: editing.courseId, payload }))
        toast.show('Curso atualizado.')
      } else {
        await createCourse(payload, idempotency.keyFor(payload))
        toast.show('Curso cadastrado. Agora adicione as disciplinas da matriz.')
      }
      closeForm()
      reload()
    } catch (caught) {
      const fe = apiFieldErrors(caught, { name: 'Informe o nome do curso.', description: 'Confira a descrição.' })
      setErrors(fe)
      setFormError(caught instanceof ApiError ? caught.message : 'Ocorreu um erro inesperado.')
    } finally {
      setSubmitting(false)
    }
  }

  const applyFilters = () => {
    const next = new URLSearchParams()
    if (filters.search.trim()) next.set('busca', filters.search.trim())
    if (filters.status) next.set('situacao', filters.status)
    setParams(next)
  }

  const columns: Column<Course>[] = [
    {
      key: 'name',
      header: 'Curso',
      render: (course) => (
        <div className="flex flex-col">
          <span className="font-semibold text-text">{course.name}</span>
          {course.description && <span className="line-clamp-2 text-caption text-text-muted">{course.description}</span>}
        </div>
      ),
    },
    { key: 'subjects', header: 'Disciplinas', render: (course) => course.subjects.length },
    { key: 'workload', header: 'Carga horária total', render: (course) => `${course.totalWorkloadHours} h` },
    {
      key: 'status',
      header: 'Situação',
      render: (course) => {
        const meta = statusMeta(COURSE_STATUS_META, course.status)
        return <StatusBadge label={meta.label} tone={meta.tone} />
      },
    },
    {
      key: 'actions',
      header: 'Ações',
      className: 'text-right',
      render: (course) => (
        <div className="flex justify-end gap-1">
          <Link
            to={`/estrutura-academica/disciplinas?curso=${course.courseId}`}
            aria-label={`Ver disciplinas de ${course.name}`}
            title="Ver disciplinas"
            className="inline-flex size-9 items-center justify-center rounded-control text-icon hover:bg-surface-muted"
          >
            <ListTree size={18} aria-hidden="true" />
          </Link>
          {canEdit && (
            <>
              <IconButton label={`Editar ${course.name}`} onClick={() => openEdit(course)}>
                <Pencil size={18} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={course.status === 'ACTIVE' ? `Inativar ${course.name}` : `Ativar ${course.name}`}
                tone={course.status === 'ACTIVE' ? 'danger' : 'default'}
                onClick={() => setStatusTarget({ course, key: newIdempotencyKey() })}
              >
                {course.status === 'ACTIVE' ? <PowerOff size={18} aria-hidden="true" /> : <Power size={18} aria-hidden="true" />}
              </IconButton>
            </>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Estrutura Acadêmica"
        titleTo="/estrutura-academica"
        trail={['Registro de Cursos']}
        actions={
          canEdit && !formOpen ? (
            <Button icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
              Novo curso
            </Button>
          ) : undefined
        }
      />

      {canEdit && formOpen && (
        <MaintenancePanel
          mode={editing ? 'edit' : 'create'}
          onSubmit={() => void submit()}
          onCancel={closeForm}
          submitting={submitting}
          error={formError && <InfoBox tone="danger" role="alert">{formError}</InfoBox>}
        >
          <TextField
            label="Nome do curso"
            value={values.name}
            maxLength={200}
            error={errors.name}
            onChange={(event) => setValues((v) => ({ ...v, name: event.target.value }))}
          />
          <Textarea
            label="Descrição (opcional)"
            rows={3}
            value={values.description}
            maxLength={2000}
            error={errors.description}
            className="sm:col-span-1 xl:col-span-2"
            onChange={(event) => setValues((v) => ({ ...v, description: event.target.value }))}
          />
        </MaintenancePanel>
      )}

      <FilterBar
        onSubmit={applyFilters}
        onClear={() => {
          setFilters({ search: '', status: '' })
          setParams(new URLSearchParams())
        }}
      >
        <TextField
          label="Buscar curso"
          value={filters.search}
          placeholder="Nome do curso"
          onChange={(event) => setFilters((f) => ({ ...f, search: event.target.value }))}
          className="min-w-64"
        />
        <Select
          label="Situação"
          placeholder="Todas"
          options={[
            { value: 'ACTIVE', label: 'Ativo' },
            { value: 'INACTIVE', label: 'Inativo' },
          ]}
          value={filters.status}
          onChange={(event) => setFilters((f) => ({ ...f, status: event.target.value }))}
          className="min-w-44"
        />
      </FilterBar>

      {error ? (
        <ErrorState message={error.message} correlationId={error.correlationId} onRetry={reload} />
      ) : (
        <>
          <Table
            caption="Cursos"
            columns={columns}
            rows={page?.data ?? []}
            rowKey={(course) => course.courseId}
            loading={loading && !page}
            empty={<EmptyState title="Nenhum curso encontrado">{canEdit ? 'Cadastre o primeiro curso em "Novo curso".' : 'Não há cursos para os filtros selecionados.'}</EmptyState>}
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

      <ConfirmDialog
        open={statusTarget !== null}
        title={statusTarget?.course.status === 'ACTIVE' ? 'Inativar curso' : 'Ativar curso'}
        description={
          statusTarget?.course.status === 'ACTIVE'
            ? `"${statusTarget.course.name}" deixa de aceitar novas turmas e matrículas.`
            : `"${statusTarget?.course.name ?? ''}" volta a aceitar novas turmas e matrículas.`
        }
        confirmLabel={statusTarget?.course.status === 'ACTIVE' ? 'Inativar' : 'Ativar'}
        tone={statusTarget?.course.status === 'ACTIVE' ? 'danger' : 'primary'}
        onClose={() => setStatusTarget(null)}
        onConfirm={async () => {
          if (!statusTarget) return
          const action = statusTarget.course.status === 'ACTIVE' ? 'inactivate' : 'activate'
          await changeCourseStatus(statusTarget.course.courseId, action, statusTarget.key)
          toast.show(action === 'inactivate' ? 'Curso inativado.' : 'Curso ativado.')
          setStatusTarget(null)
          reload()
        }}
      />
    </div>
  )
}
