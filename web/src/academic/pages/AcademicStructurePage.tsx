import { Link } from 'react-router-dom'
import { ArrowRight, BookMarked, GraduationCap, Users, type LucideIcon } from 'lucide-react'
import { InfoBox } from '../../design-system/InfoBox'
import { PageHeader } from '../../design-system/PageHeader'
import { useCurrentUser } from '../../session/session-context'

const RESOURCES: { to: string; title: string; description: string; icon: LucideIcon }[] = [
  {
    to: '/estrutura-academica/cursos',
    title: 'Registro de Cursos',
    description: 'Cursos oferecidos pela escola, com descrição, carga horária total e situação.',
    icon: GraduationCap,
  },
  {
    to: '/estrutura-academica/disciplinas',
    title: 'Registro de Disciplinas',
    description: 'Matriz curricular de cada curso: disciplinas, carga horária, período e pré-requisitos.',
    icon: BookMarked,
  },
  {
    to: '/estrutura-academica/ofertas',
    title: 'Turmas e Ofertas',
    description: 'Turmas de cada curso e as disciplinas ofertadas nelas, com professor e horário.',
    icon: Users,
  },
]

/** Índice da Estrutura Acadêmica (spec 05 §5.5.4): informativo e cartões para as subpáginas. */
export function AcademicStructurePage() {
  const user = useCurrentUser()
  const canEdit = user.role === 'COORDINATOR'
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Estrutura Acadêmica" />
      <InfoBox title="Como montar a estrutura">
        {canEdit
          ? 'Cadastre o curso, adicione as disciplinas à matriz, crie a turma e oferte cada disciplina com professor e horário. Depois disso, o professor já consegue planejar as aulas da oferta.'
          : 'Consulte cursos, disciplinas, turmas e ofertas. Só a coordenação altera a estrutura acadêmica.'}
      </InfoBox>
      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {RESOURCES.map(({ to, title, description, icon: Icon }) => (
          <li key={to}>
            <Link to={to} className="group flex h-full flex-col gap-3 rounded-card border border-border p-5 hover:border-primary">
              <span className="inline-flex size-10 items-center justify-center rounded-card bg-primary/10 text-primary">
                <Icon size={20} aria-hidden="true" />
              </span>
              <span className="flex items-center justify-between gap-2 text-body font-semibold">
                {title}
                <ArrowRight size={16} aria-hidden="true" className="text-text-muted group-hover:text-primary" />
              </span>
              <span className="text-body text-text-muted">{description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
