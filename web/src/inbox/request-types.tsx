import { FileText, Lock, type LucideIcon } from 'lucide-react'
import {
  approveAbsenceJustification,
  listAbsenceJustifications,
  rejectAbsenceJustification,
  type AbsenceJustificationItem,
  type JustificationStatus,
} from '../api/attendance'
import {
  approveEnrollmentLockRequest,
  listEnrollments,
  rejectEnrollmentLockRequest,
  type Enrollment,
  type LockRequestStatus,
} from '../api/enrollments'
import type { PaginationMeta } from '../api/pagination'
import { formatDateTimeBr } from '../attendance/attendance-labels'
import type { Column } from '../design-system/Table'
import { formatLessonDate, formatTimeRange } from '../lessons/lesson-format'
import type { CatalogLookups } from './catalog-lookups'
import { DecisionCell, JustificationFileButton, ReasonCell, StudentCell } from './InboxCells'

export const PAGE_SIZE = 20

export interface InboxFilters {
  /** Valor de `statusOptions`; `ALL` não filtra. */
  status: string
  studentId?: string
}

export interface StatusOption {
  value: string
  label: string
}

/** Definição de um tipo de solicitação (spec 05 §5.5.8). A página só percorre esta lista. */
export interface RequestType<T> {
  key: string
  label: string
  icon: LucideIcon
  description: string
  statusOptions: StatusOption[]
  countPending(signal?: AbortSignal): Promise<number>
  list(filters: InboxFilters, page: number, lookups: CatalogLookups, signal?: AbortSignal): Promise<{ data: T[]; meta: PaginationMeta }>
  rowKey(row: T): string
  isPending(row: T): boolean
  /** Título do diálogo de decisão: quem pediu e o quê. */
  summary(row: T, lookups: CatalogLookups): string
  columns(lookups: CatalogLookups): Column<T>[]
  approve(row: T, response: string | null, idempotencyKey: string): Promise<void>
  reject(row: T, response: string, idempotencyKey: string): Promise<void>
  approveWarning?: string
  /** Códigos `409` de quando o pedido deixou de estar pendente. */
  notPendingCodes: string[]
}

const lockRequestType: RequestType<Enrollment> = {
  key: 'trancamento',
  label: 'Trancamentos',
  icon: Lock,
  description: 'Pedidos de trancamento de matrícula feitos pelos alunos.',
  // O pedido vive na matrícula: sem filtro de estado a listagem traria matrículas sem pedido.
  statusOptions: [
    { value: 'PENDING', label: 'Pendentes' },
    { value: 'APPROVED', label: 'Aprovados' },
    { value: 'REJECTED', label: 'Reprovados' },
    { value: 'CANCELED', label: 'Desistências' },
  ],
  async countPending(signal) {
    const page = await listEnrollments({ page: 1, limit: 1, lockRequestStatus: 'PENDING' }, signal)
    return page.meta.total
  },
  async list(filters, page, lookups, signal) {
    const [result] = await Promise.all([
      listEnrollments(
        {
          page,
          limit: PAGE_SIZE,
          lockRequestStatus: filters.status as LockRequestStatus,
          ...(filters.studentId ? { studentId: filters.studentId } : {}),
        },
        signal,
      ),
      lookups.ensureCatalog(),
    ])
    const data = [...result.data].sort((a, b) =>
      (b.lockRequest?.requestedAt ?? '').localeCompare(a.lockRequest?.requestedAt ?? ''),
    )
    return { data, meta: result.meta }
  },
  rowKey: (row) => row.enrollmentId,
  isPending: (row) => row.lockRequest?.status === 'PENDING',
  summary: (row, lookups) =>
    `${row.student?.fullName ?? 'Aluno não encontrado'} · ${lookups.courseName(row.courseId)} · ${lookups.groupLabel(row.classroomGroupId)}`,
  columns: (lookups) => [
    { key: 'student', header: 'Aluno', render: (row) => <StudentCell student={row.student} /> },
    {
      key: 'requestedAt',
      header: 'Data do pedido',
      render: (row) => (row.lockRequest ? formatDateTimeBr(row.lockRequest.requestedAt) : '—'),
    },
    {
      key: 'classroom',
      header: 'Curso e turma',
      render: (row) => (
        <div className="flex flex-col">
          <span>{lookups.courseName(row.courseId)}</span>
          <span className="text-caption text-text-muted">{lookups.groupLabel(row.classroomGroupId)}</span>
        </div>
      ),
    },
    { key: 'reason', header: 'Motivo', render: (row) => <ReasonCell reason={row.lockRequest?.reason ?? ''} /> },
    {
      key: 'status',
      header: 'Estado do pedido',
      render: (row) =>
        row.lockRequest ? <DecisionCell status={row.lockRequest.status} response={row.lockRequest.response} /> : '—',
    },
  ],
  approve: (row, response, key) => approveEnrollmentLockRequest(row.enrollmentId, response, key),
  reject: (row, response, key) => rejectEnrollmentLockRequest(row.enrollmentId, response, key),
  approveWarning: 'A matrícula será trancada e a vaga na turma, liberada.',
  notPendingCodes: ['ENROLLMENT_LOCK_REQUEST_NOT_PENDING'],
}

const ATTENDANCE_LABELS: Record<string, string> = {
  ABSENT: 'Falta',
  PARTIAL_ABSENCE: 'Falta parcial',
  EXCUSED_ABSENCE: 'Falta abonada',
  PRESENT: 'Presente',
  PENDING: 'Pendente',
}

function lessonLabel(lookups: CatalogLookups, lessonId: string): { title: string; detail: string } {
  const lesson = lookups.lesson(lessonId)
  if (!lesson) return { title: 'Aula não localizada', detail: '' }
  return {
    title: lookups.subjectName(lesson.subjectId),
    detail: `${formatLessonDate(lesson.scheduledFor)} · ${formatTimeRange(lesson.startTime, lesson.endTime)}`,
  }
}

const justificationType: RequestType<AbsenceJustificationItem> = {
  key: 'justificativa',
  label: 'Justificativas de falta',
  icon: FileText,
  description: 'Justificativas de falta enviadas pelos alunos, com ou sem comprovante.',
  statusOptions: [
    { value: 'PENDING', label: 'Pendentes' },
    { value: 'APPROVED', label: 'Aprovadas' },
    { value: 'REJECTED', label: 'Reprovadas' },
    { value: 'ALL', label: 'Todas' },
  ],
  async countPending(signal) {
    const page = await listAbsenceJustifications({ page: 1, limit: 1, status: 'PENDING' }, signal)
    return page.meta.total
  },
  async list(filters, page, lookups, signal) {
    const [result] = await Promise.all([
      listAbsenceJustifications(
        {
          page,
          limit: PAGE_SIZE,
          ...(filters.status !== 'ALL' ? { status: filters.status as JustificationStatus } : {}),
          ...(filters.studentId ? { memberId: filters.studentId } : {}),
        },
        signal,
      ),
      lookups.ensureCatalog(),
    ])
    await lookups.ensureLessons(result.data.map((row) => row.lessonId), signal)
    return result
  },
  rowKey: (row) => row.absenceJustificationId,
  isPending: (row) => row.status === 'PENDING',
  summary: (row, lookups) => {
    const lesson = lessonLabel(lookups, row.lessonId)
    return `${row.student?.fullName ?? 'Aluno não encontrado'} · ${lesson.title}${lesson.detail ? ` · ${lesson.detail}` : ''}`
  },
  columns: (lookups) => [
    { key: 'student', header: 'Aluno', render: (row) => <StudentCell student={row.student} /> },
    { key: 'createdAt', header: 'Data do pedido', render: (row) => formatDateTimeBr(row.createdAt) },
    {
      key: 'lesson',
      header: 'Aula',
      render: (row) => {
        const lesson = lessonLabel(lookups, row.lessonId)
        return (
          <div className="flex flex-col">
            <span>{lesson.title}</span>
            {lesson.detail && <span className="text-caption text-text-muted">{lesson.detail}</span>}
          </div>
        )
      },
    },
    {
      key: 'attendance',
      header: 'Frequência',
      render: (row) => ATTENDANCE_LABELS[row.attendanceStatus] ?? row.attendanceStatus,
    },
    {
      key: 'reason',
      header: 'Motivo',
      render: (row) => (
        <div className="flex flex-col items-start gap-2">
          <ReasonCell reason={row.reason} />
          {row.fileId && <JustificationFileButton absenceJustificationId={row.absenceJustificationId} />}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Estado',
      render: (row) => <DecisionCell status={row.status} response={row.response} />,
    },
  ],
  approve: (row, response, key) => approveAbsenceJustification(row.absenceJustificationId, { response }, key),
  reject: (row, response, key) => rejectAbsenceJustification(row.absenceJustificationId, { response }, key),
  approveWarning: 'A falta passa a contar como abonada na frequência do aluno.',
  notPendingCodes: ['ABSENCE_JUSTIFICATION_ALREADY_DECIDED'],
}

/** Registro de tipos (ordem das abas). Novo tipo de solicitação entra só aqui. */
export const REQUEST_TYPES = [lockRequestType, justificationType] as unknown as RequestType<object>[]
