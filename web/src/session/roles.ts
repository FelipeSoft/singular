import type { Role } from '../api/auth'

/** Perfil em português no cabeçalho e nas telas (spec 05 §5.1). */
export const ROLE_LABELS: Record<Role, string> = {
  STUDENT: 'Aluno',
  TEACHER: 'Professor',
  COORDINATOR: 'Coordenador',
  ADMINISTRATIVE_STAFF: 'Secretaria',
}

export const ALL_ROLES: readonly Role[] = ['STUDENT', 'TEACHER', 'ADMINISTRATIVE_STAFF', 'COORDINATOR']
export const MANAGER_ROLES: readonly Role[] = ['ADMINISTRATIVE_STAFF', 'COORDINATOR']
