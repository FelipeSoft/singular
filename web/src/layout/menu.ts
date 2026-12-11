import { BookOpen, UserKey, ClipboardCheck, FileBarChart, GraduationCap, House, Inbox, Users, type LucideIcon } from 'lucide-react'
import type { Role } from '../api/auth'

/** Menu por perfil (spec 05 §5.2). A mesma tabela alimenta o menu lateral e as rotas. */
export interface MenuItem {
  label: string
  path: string
  roles: readonly Role[]
  /** Subpáginas ("Estrutura Acadêmica > ...") deixam o item ativo. */
  matchPrefix?: boolean
}

export interface MenuGroup {
  label: string
  icon: LucideIcon
  items: MenuItem[]
}

const S: Role = 'STUDENT'
const T: Role = 'TEACHER'
const A: Role = 'ADMINISTRATIVE_STAFF'
const C: Role = 'COORDINATOR'

export const TOP_ITEMS: (MenuItem & { icon: LucideIcon })[] = [
  { label: 'Página Inicial', path: '/', roles: [S, T, A, C], icon: House },
  { label: 'Caixa de Entrada', path: '/solicitacoes', roles: [A, C], icon: Inbox },
]

export const MENU_GROUPS: MenuGroup[] = [
  {
    label: 'Aulas',
    icon: BookOpen,
    items: [
      { label: 'Cronograma de Aulas', path: '/aulas/cronograma', roles: [S, T, A, C] },
      { label: 'Planejamento de Aulas', path: '/aulas/planejamento', roles: [T, C] },
      { label: 'Execução de Aulas', path: '/aulas/execucao', roles: [T, C] },
      { label: 'Materiais Didáticos', path: '/aulas/materiais', roles: [S] },
      { label: 'Estrutura Acadêmica', path: '/estrutura-academica', roles: [T, A, C], matchPrefix: true },
    ],
  },
  {
    label: 'Frequência',
    icon: ClipboardCheck,
    items: [
      { label: 'Minha Frequência', path: '/frequencia/minha', roles: [S] },
      { label: 'Justificar Ausência', path: '/frequencia/justificar', roles: [S] },
    ],
  },
  {
    label: 'Matrículas',
    icon: GraduationCap,
    items: [
      { label: 'Registro de Matrículas', path: '/matriculas', roles: [S, T, A, C] },
    ],
  },
  {
    label: 'Pessoas',
    icon: Users,
    items: [{ label: 'Gestão de Pessoas', path: '/pessoas', roles: [A, C] }],
  },
  {
    label: 'Usuários',
    icon: UserKey,
    items: [{ label: 'Gestão de Usuários', path: '/usuarios', roles: [A, C] }],
  },
  {
    label: 'Relatórios',
    icon: FileBarChart,
    items: [{ label: 'Relatórios', path: '/relatorios', roles: [T, A, C] }],
  },
]

export function groupsForRole(role: Role): MenuGroup[] {
  return MENU_GROUPS.map((group) => ({
    ...group,
    items: group.items
      .filter((item) => item.roles.includes(role))
      .map((item) =>
        role === S && item.path === '/matriculas' ? { ...item, label: 'Minhas Matrículas' } : item,
      ),
  })).filter((group) => group.items.length > 0)
}

export function topItemsForRole(role: Role) {
  return TOP_ITEMS.filter((i) => i.roles.includes(role))
}

/** Todas as entradas do menu, para gerar as rotas e o "Acesso rápido". */
export const ALL_MENU_ITEMS: MenuItem[] = [...TOP_ITEMS, ...MENU_GROUPS.flatMap((g) => g.items)]
