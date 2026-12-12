import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarPlus, Paperclip, Pencil, Trash2 } from 'lucide-react'
import { z } from 'zod'
import { ApiError, newIdempotencyKey } from '../../api/client'
import { listLessons, removeLesson, scheduleLesson, updateLesson, type LessonListItem, type ListLessonsQuery } from '../../api/lessons'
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
import { TextField } from '../../design-system/TextField'
import { Textarea } from '../../design-system/Textarea'
import { apiFieldErrors, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { useToast } from '../../design-system/toast-context'
import { useCurrentUser } from '../../session/session-context'
import { LessonCard } from '../components/LessonCard'
import { LessonDetailsDialog } from '../components/LessonDetailsDialog'
import { LESSON_STATUS_OPTIONS, formatLessonDate, minutesOf, parseLessonStatus, todayIso } from '../lesson-format'
import { loadLessonOfferings, type LessonOffering } from '../offerings'

const PAGE_SIZE = 20
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const lessonFormSchema = z
  .object({
    offeringKey: z.string(),
    scheduledFor: z.string().regex(DATE, 'Informe a data da aula.'),
    startTime: z.string().regex(TIME, 'Informe o início.'),
    endTime: z.string().regex(TIME, 'Informe o término.'),
    room: z.string().trim().max(60, 'Use no máximo 60 caracteres.'),
    content: z.string().trim().min(1, 'Descreva o plano da aula.').max(4000, 'Use no máximo 4000 caracteres.'),
  })
  .refine((v) => !TIME.test(v.startTime) || !TIME.test(v.endTime) || v.endTime > v.startTime, {
    path: ['endTime'],
    message: 'O término precisa ser depois do início.',
  })
  .refine((v) => new Date(`${v.scheduledFor}T12:00:00Z`).getUTCDay() !== 0, {
    path: ['scheduledFor'],
    message: 'A escola não funciona aos domingos.',
  })

const EMPTY_FORM = { offeringKey: '', scheduledFor: '', startTime: '', endTime: '', room: '', content: '' }

const API_FIELD_MESSAGES: Record<string, string> = {
  scheduledFor: 'Confira a data.',
  startTime: 'Confira o início.',
  endTime: 'Confira o término.',
  room: 'Use no máximo 60 caracteres.',
  content: 'Descreva o plano da aula.',
}

function readQuery(params: URLSearchParams) {
  const page = Number(params.get('page'))
  const de = params.get('de') ?? ''
  const ate = params.get('ate') ?? ''
  const situacao = params.get('situacao')
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    limit: PAGE_SIZE,
    // Por padrão o planejamento mostra o que ainda vai acontecer.
    status: situacao === 'todas' ? undefined : parseLessonStatus(situacao) ?? 'SCHEDULED',
    startDate: DATE.test(de) ? de : undefined,
    endDate: DATE.test(ate) ? ate : undefined,
  } satisfies ListLessonsQuery
}

/** `SEG 08:00-10:00` → início e término sugeridos para a aula. */
function slotTimes(slot: string): { start: string; end: string } | null {
  const match = /(\d{2}:\d{2})-(\d{2}:\d{2})/.exec(slot)
  return match ? { start: match[1], end: match[2] } : null
}

/** Planejamento de Aulas (spec 05 §5.5.2): agendar, atualizar o plano, anexar materiais e remover. */
export function LessonPlanningPage() {
  const user = useCurrentUser()
  const toast = useToast()
  const isTeacher = user.role === 'TEACHER'
  const [params, setParams] = useSearchParams()
  const query = readQuery(params)
  const queryKey = JSON.stringify(query)
  const [draft, setDraft] = useState({ status: params.get('situacao') ?? '', startDate: query.startDate ?? '', endDate: query.endDate ?? '' })

  const loadOfferings = useCallback(
    (signal: AbortSignal) => loadLessonOfferings(isTeacher ? user.memberId : null, signal),
    [isTeacher, user.memberId],
  )
  const offerings = useLoad(loadOfferings)
  const offeringByKey = useMemo(() => new Map((offerings.data ?? []).map((o) => [o.key, o])), [offerings.data])

  const loadLessons = useCallback(
    (signal: AbortSignal) => {
      const q = JSON.parse(queryKey) as ListLessonsQuery
      return listLessons({ ...q, ...(isTeacher && user.memberId ? { memberId: user.memberId } : {}) }, signal)
    },
    [queryKey, isTeacher, user.memberId],
  )
  const lessons = useLoad(loadLessons)
  const page = lessons.data ?? lessons.last

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<LessonListItem | null>(null)
  const [values, setValues] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const idempotency = useIdempotencyKey()
  const [removeTarget, setRemoveTarget] = useState<{ lesson: LessonListItem; key: string } | null>(null)
  const [materialsOf, setMaterialsOf] = useState<LessonListItem | null>(null)

  const missingMember = isTeacher && !user.memberId

  const openCreate = () => {
    setEditing(null)
    setValues(EMPTY_FORM)
    setErrors({})
    setFormError(null)
    setFormOpen(true)
  }

  const openEdit = (lesson: LessonListItem) => {
    setEditing(lesson)
    setValues({
      offeringKey: `${lesson.classroomGroupId}:${lesson.subjectId}`,
      scheduledFor: lesson.scheduledFor,
      startTime: lesson.startTime.slice(0, 5),
      endTime: lesson.endTime.slice(0, 5),
      room: lesson.room ?? '',
      content: lesson.content,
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

  const chooseOffering = (key: string) => {
    const offering = offeringByKey.get(key)
    const times = offering ? slotTimes(offering.scheduleSlot) : null
    setValues((v) => ({
      ...v,
      offeringKey: key,
      ...(times && !v.startTime && !v.endTime ? { startTime: times.start, endTime: times.end } : {}),
    }))
    setErrors((e) => ({ ...e, offeringKey: '' }))
  }

  const submit = async () => {
    const parsed = lessonFormSchema.safeParse(values)
    const offering: LessonOffering | undefined = offeringByKey.get(values.offeringKey)
    const nextErrors = parsed.success ? {} : zodFieldErrors(parsed.error)
    if (!editing && !offering) nextErrors.offeringKey = 'Selecione a turma e a disciplina.'
    if (!parsed.success || Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }
    const form = parsed.data
    const timing = {
      scheduledFor: form.scheduledFor,
      startTime: form.startTime,
      endTime: form.endTime,
      lessonDurationMinutes: minutesOf(form.endTime) - minutesOf(form.startTime),
      room: form.room || null,
      content: form.content,
    }
    setErrors({})
    setSubmitting(true)
    setFormError(null)
    try {
      if (editing) {
        await updateLesson(editing.lessonId, timing, idempotency.keyFor({ id: editing.lessonId, timing }))
        toast.show('Plano de aula atualizado.')
      } else if (offering) {
        const payload = { classroomGroupId: offering.classroomGroupId, subjectId: offering.subjectId, memberId: offering.teacherId, ...timing }
        await scheduleLesson(payload, idempotency.keyFor(payload))
        toast.show(`Aula agendada para ${formatLessonDate(form.scheduledFor)}.`)
      }
      closeForm()
      lessons.reload()
    } catch (caught) {
      setErrors(apiFieldErrors(caught, API_FIELD_MESSAGES))
      setFormError(caught instanceof ApiError ? caught.message : 'Ocorreu um erro inesperado.')
      if (caught instanceof ApiError && caught.status === 409 && editing) lessons.reload()
    } finally {
      setSubmitting(false)
    }
  }

  const editingOfferingLabel = editing
    ? offeringByKey.get(values.offeringKey)?.label ?? `${editing.subjectName ?? 'Disciplina'} — ${editing.courseName ?? 'Curso'}${editing.academicTerm ? `, Turma ${editing.academicTerm}` : ''}`
    : ''

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Planejamento de Aulas"
        actions={
          !formOpen && !missingMember ? (
            <Button icon={<CalendarPlus size={16} aria-hidden="true" />} onClick={openCreate}>
              Agendar aula
            </Button>
          ) : undefined
        }
      />

      <InfoBox title="Do planejamento à chamada">
        Agende a aula numa oferta da turma, escreva o plano e anexe os materiais. No dia da aula, use o{' '}
        <Link to="/aulas/cronograma" className="font-semibold underline">Cronograma de Aulas</Link> para marcar como ministrada e fazer a chamada.
      </InfoBox>

      {missingMember && (
        <InfoBox tone="warning" title="Sua conta não está vinculada a um cadastro de professor.">
          Peça à secretaria para vincular sua conta em Gestão de Pessoas antes de agendar aulas.
        </InfoBox>
      )}

      {formOpen && (
        <MaintenancePanel
          mode={editing ? 'edit' : 'create'}
          onSubmit={() => void submit()}
          onCancel={closeForm}
          submitting={submitting}
          error={
            <>
              {!editing && offerings.error && (
                <ErrorState message={offerings.error.message} correlationId={offerings.error.correlationId} onRetry={offerings.reload} />
              )}
              {!editing && offerings.data && offerings.data.length === 0 && (
                <InfoBox tone="warning" title="Nenhuma oferta disponível.">
                  {isTeacher
                    ? 'Você ainda não foi alocado em nenhuma disciplina de turma aberta ou em andamento. Fale com a coordenação.'
                    : 'Oferte disciplinas nas turmas em Estrutura Acadêmica > Turmas e Ofertas.'}
                </InfoBox>
              )}
              {formError && <InfoBox tone="danger" role="alert">{formError}</InfoBox>}
            </>
          }
        >
          {editing ? (
            <TextField label="Turma e disciplina" value={editingOfferingLabel} readOnly className="sm:col-span-2 xl:col-span-3" />
          ) : (
            <Select
              label="Turma e disciplina"
              placeholder={offerings.loading ? 'Carregando ofertas…' : 'Selecione'}
              options={(offerings.data ?? []).map((o) => ({ value: o.key, label: o.label }))}
              value={values.offeringKey}
              error={errors.offeringKey || undefined}
              disabled={offerings.loading}
              onChange={(e) => chooseOffering(e.target.value)}
              className="sm:col-span-2 xl:col-span-3"
            />
          )}
          <TextField label="Data" type="date" min={editing ? undefined : todayIso()} value={values.scheduledFor} error={errors.scheduledFor}
            onChange={(e) => setValues((v) => ({ ...v, scheduledFor: e.target.value }))} />
          <TextField label="Início" type="time" value={values.startTime} error={errors.startTime}
            hint="Segunda a sexta, 07:00 às 22:30; sábado até 13:00."
            onChange={(e) => setValues((v) => ({ ...v, startTime: e.target.value }))} />
          <TextField label="Término" type="time" value={values.endTime} error={errors.endTime}
            onChange={(e) => setValues((v) => ({ ...v, endTime: e.target.value }))} />
          <TextField label="Sala (opcional)" placeholder="Laboratório 9" maxLength={60} value={values.room} error={errors.room}
            onChange={(e) => setValues((v) => ({ ...v, room: e.target.value }))} />
          <Textarea label="Plano de aula" rows={5} maxLength={4000} value={values.content} error={errors.content}
            className="sm:col-span-2 xl:col-span-3"
            onChange={(e) => setValues((v) => ({ ...v, content: e.target.value }))} />
        </MaintenancePanel>
      )}

      <FilterBar
        onSubmit={() => {
          const next = new URLSearchParams()
          if (draft.status) next.set('situacao', draft.status)
          if (draft.startDate) next.set('de', draft.startDate)
          if (draft.endDate) next.set('ate', draft.endDate)
          setParams(next)
        }}
        onClear={() => {
          setDraft({ status: '', startDate: '', endDate: '' })
          setParams(new URLSearchParams())
        }}
      >
        <Select
          label="Situação"
          options={[{ value: '', label: 'Agendada' }, { value: 'todas', label: 'Todas' }, ...LESSON_STATUS_OPTIONS.filter((o) => o.value !== 'SCHEDULED')]}
          value={draft.status}
          onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}
          className="min-w-44"
        />
        <TextField label="De" type="date" value={draft.startDate} onChange={(e) => setDraft((d) => ({ ...d, startDate: e.target.value }))} className="min-w-44" />
        <TextField label="Até" type="date" value={draft.endDate} onChange={(e) => setDraft((d) => ({ ...d, endDate: e.target.value }))} className="min-w-44" />
      </FilterBar>

      {lessons.error ? (
        <ErrorState message={lessons.error.message} correlationId={lessons.error.correlationId} onRetry={lessons.reload} />
      ) : !page ? (
        <div className="rounded-card border border-border p-8 text-center text-text-muted">Carregando aulas…</div>
      ) : page.data.length === 0 ? (
        <EmptyState title="Nenhuma aula encontrada">
          {query.status === 'SCHEDULED' ? 'Não há aulas agendadas para os filtros selecionados. Use "Agendar aula" para criar uma.' : 'Não há aulas para os filtros selecionados.'}
        </EmptyState>
      ) : (
        <section className="flex flex-col gap-3" aria-label="Aulas planejadas" aria-busy={lessons.loading || undefined}>
          {page.data.map((lesson) => (
            <LessonCard
              key={lesson.lessonId}
              lesson={lesson}
              actions={
                <>
                  <Button variant="ghost" icon={<Paperclip size={16} aria-hidden="true" />} onClick={() => setMaterialsOf(lesson)}>
                    Materiais{lesson.fileIds.length ? ` (${lesson.fileIds.length})` : ''}
                  </Button>
                  {lesson.status === 'SCHEDULED' && (
                    <>
                      <IconButton label="Editar plano de aula" onClick={() => openEdit(lesson)}>
                        <Pencil size={18} aria-hidden="true" />
                      </IconButton>
                      <IconButton label="Remover aula" tone="danger" onClick={() => setRemoveTarget({ lesson, key: newIdempotencyKey() })}>
                        <Trash2 size={18} aria-hidden="true" />
                      </IconButton>
                    </>
                  )}
                </>
              }
            />
          ))}
        </section>
      )}

      {page && !lessons.error && (
        <Pagination
          meta={page.meta}
          onPageChange={(next) => {
            const p = new URLSearchParams(params)
            p.set('page', String(next))
            setParams(p)
          }}
        />
      )}

      {materialsOf && (
        <LessonDetailsDialog lesson={materialsOf} canManageMaterials onClose={() => setMaterialsOf(null)} onChanged={lessons.reload} />
      )}

      <ConfirmDialog
        open={removeTarget !== null}
        title="Remover aula"
        description={
          removeTarget
            ? `${removeTarget.lesson.subjectName ?? 'Aula'} de ${formatLessonDate(removeTarget.lesson.scheduledFor)} sai do cronograma. Para manter o registro, cancele a aula no Cronograma em vez de remover.`
            : undefined
        }
        confirmLabel="Remover"
        tone="danger"
        onClose={() => setRemoveTarget(null)}
        onConfirm={async () => {
          if (!removeTarget) return
          await removeLesson(removeTarget.lesson.lessonId, removeTarget.key)
          toast.show('Aula removida.')
          setRemoveTarget(null)
          lessons.reload()
        }}
      />
    </div>
  )
}
