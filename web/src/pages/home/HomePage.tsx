import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { PageHeader } from '../../design-system/PageHeader'
import { groupsForRole, topItemsForRole } from '../../layout/menu'
import { useCurrentUser } from '../../session/session-context'

/**
 * Página Inicial (spec 05 §5.3). No recorte de IAM só o "Acesso rápido" existe: os indicadores e
 * as próximas aulas dependem das rotas de Matrículas, Aulas e Frequência.
 */
export function HomePage() {
  const user = useCurrentUser()
  const firstName = user.fullName?.split(' ')[0]
  const shortcuts = [
    ...topItemsForRole(user.role).filter((i) => i.path !== '/'),
    ...groupsForRole(user.role).flatMap((g) => g.items.map((i) => ({ ...i, icon: g.icon }))),
  ]

  return (
    <>
      <PageHeader title={firstName ? `Olá, ${firstName}` : 'Página Inicial'} />
      <section aria-labelledby="shortcuts" className="flex flex-col gap-20">
        <h2 id="shortcuts" className="text-section-title font-semibold">
          Acesso rápido
        </h2>
        <ul className="grid gap-20 sm:grid-cols-2 xl:grid-cols-3">
          {shortcuts.map(({ icon: Icon, label, path }) => (
            <li key={path}>
              <Link to={path} className="group flex items-center gap-4 rounded-card border border-border p-20 hover:border-primary">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-card bg-primary/10 text-primary">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span className="flex-1 text-body font-semibold">{label}</span>
                <ArrowRight size={16} aria-hidden="true" className="text-text-muted group-hover:text-primary" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
