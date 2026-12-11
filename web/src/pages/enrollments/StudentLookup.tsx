import { useEffect, useState } from 'react'
import { listMembers, type MemberListItem } from '../../api/people'
import { TextField } from '../../design-system/TextField'

export interface StudentOption {
  memberId: string
  fullName: string
  email: string
}

function toOption(member: MemberListItem): StudentOption {
  return { memberId: member.memberId, fullName: member.fullName, email: member.email }
}

export function StudentLookup({
  label = 'Aluno',
  value,
  onChange,
}: {
  label?: string
  value: StudentOption | null
  onChange(value: StudentOption | null): void
}) {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState<{ query: string; students: StudentOption[]; error: string | null } | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const query = search.trim()

  useEffect(() => {
    if (value || query.length < 2) return

    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      listMembers(
        { memberAffiliationType: 'STUDENT', status: 'ACTIVE', search: query, page: 1, limit: 10 },
        controller.signal,
      )
        .then((page) => {
          setResult({ query, students: page.data.map(toOption), error: null })
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          setResult({
            query,
            students: [],
            error: error instanceof Error ? error.message : 'Não foi possível buscar alunos.',
          })
        })
    }, 250)

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [query, retryToken, value])

  if (value) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-label font-medium text-text-muted">{label}</span>
        <div className="flex min-h-10 items-center justify-between gap-3 rounded-control border border-border px-3 py-2">
          <span className="min-w-0">
            <span className="block truncate text-body font-medium">{value.fullName}</span>
            <span className="block truncate text-caption text-text-muted">{value.email}</span>
          </span>
          <button
            type="button"
            className="shrink-0 text-caption font-semibold underline"
            onClick={() => {
              setSearch('')
              onChange(null)
            }}
          >
            Trocar
          </button>
        </div>
      </div>
    )
  }

  const currentResult = result?.query === query ? result : null
  const loading = query.length >= 2 && currentResult === null

  return (
    <div className="flex flex-col gap-2">
      <TextField
        label={label}
        type="search"
        autoComplete="off"
        placeholder="Digite ao menos 2 caracteres"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value)
          onChange(null)
        }}
      />
      {query.length < 2 ? (
        <p className="text-caption text-text-muted">Busque pelo nome ou e-mail do aluno.</p>
      ) : loading ? (
        <p className="text-caption text-text-muted" role="status">Buscando alunos…</p>
      ) : currentResult?.error ? (
        <div className="flex items-center gap-3 text-caption text-danger" role="alert">
          <span>{currentResult.error}</span>
          <button type="button" className="font-semibold underline" onClick={() => setRetryToken((n) => n + 1)}>
            Tentar novamente
          </button>
        </div>
      ) : currentResult?.students.length ? (
        <ul className="max-h-56 overflow-y-auto rounded-control border border-border" aria-label="Resultados de alunos">
          {currentResult.students.map((student) => (
            <li key={student.memberId} className="border-b border-border last:border-b-0">
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                onClick={() => onChange(student)}
              >
                <span className="block text-body font-medium">{student.fullName}</span>
                <span className="block text-caption text-text-muted">{student.email}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-caption text-text-muted">Nenhum aluno ativo encontrado.</p>
      )}
    </div>
  )
}
