import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { LogIn } from 'lucide-react'
import { z } from 'zod'
import { ApiError } from '../../api/client'
import { Button } from '../../design-system/Button'
import { InfoBox } from '../../design-system/InfoBox'
import { TextField } from '../../design-system/TextField'
import { apiFieldErrors, errorMessage, zodFieldErrors, type FieldErrors } from '../../design-system/form-errors'
import { Logo } from '../../layout/Header'
import { useSession } from '../../session/session-context'

const schema = z.object({
  email: z.string().trim().min(1, 'Informe o e-mail.').email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe a senha.'),
})

interface LocationState {
  from?: string
  reason?: 'initial' | 'expired' | 'signed-out'
}

/** Login (spec 05 §4 e §5.5.6): `POST /auth/login` e depois `GET /auth/me`. */
export function LoginPage() {
  const { state, signIn } = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const { from, reason } = (location.state ?? {}) as LocationState
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const targetPath = from && from !== '/login' ? from : '/'

  if (state.status === 'authenticated') {
    return <Navigate to={targetPath} replace />
  }

  const expired = (state.status === 'anonymous' && state.reason === 'expired') || reason === 'expired'

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    const parsed = schema.safeParse({ email, password })
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error))
      return
    }
    setFieldErrors({})
    setSubmitting(true)
    try {
      await signIn(parsed.data.email, parsed.data.password)
      navigate(targetPath, { replace: true })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        setFieldErrors(apiFieldErrors(error, { email: 'Informe um e-mail válido.', password: 'Informe a senha.' }))
      }
      setFormError(errorMessage(error))
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') setPassword('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-sidebar-bg p-20">
      <div className="flex w-full max-w-sm flex-col gap-25 rounded-card border border-border bg-background p-35">
        <div className="flex flex-col items-center gap-2 text-center">
          <Logo />
          <h1 className="text-page-title font-bold">Entrar</h1>
          <p className="text-body text-text-muted">Use o e-mail e a senha da sua conta.</p>
        </div>

        {expired && !formError && (
          <InfoBox tone="warning" role="status" title="Sua sessão terminou">
            Entre de novo para continuar de onde parou.
          </InfoBox>
        )}
        {formError && (
          <InfoBox tone="danger" role="alert">
            {formError}
          </InfoBox>
        )}

        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField
            label="E-mail"
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
          />
          <TextField
            label="Senha"
            revealable
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          <Button type="submit" loading={submitting} icon={<LogIn size={16} aria-hidden="true" />} className="mt-1 w-full">
            Entrar
          </Button>
        </form>
      </div>
    </main>
  )
}