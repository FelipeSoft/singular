import { Link } from 'react-router-dom'
import { SearchX } from 'lucide-react'

export function NotFoundPage() {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center">
      <SearchX size={36} aria-hidden="true" className="text-text-muted" />
      <h1 className="text-page-title font-bold">Página não encontrada</h1>
      <p className="text-body text-text-muted">O endereço não existe ou mudou.</p>
      <Link to="/" className="text-body font-semibold text-primary underline-offset-4 hover:underline">
        Voltar à Página Inicial
      </Link>
    </div>
  )
}
