import { Link } from 'react-router-dom'
import { ShieldX } from 'lucide-react'

/** Rota fora do perfil (spec 05 §4). */
export function ForbiddenPage() {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center">
      <ShieldX size={36} aria-hidden="true" className="text-danger" />
      <h1 className="text-page-title font-bold">Sem permissão</h1>
      <p className="text-body text-text-muted">Seu perfil não tem acesso a esta página.</p>
      <Link to="/" className="text-body font-semibold text-primary underline-offset-4 hover:underline">
        Voltar à Página Inicial
      </Link>
    </div>
  )
}
