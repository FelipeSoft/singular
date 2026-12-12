export const MemberAffiliationType = {
  STUDENT: 'STUDENT',
  TEACHER: 'TEACHER',
  COORDINATOR: 'COORDINATOR',
  ADMINISTRATIVE_STAFF: 'ADMINISTRATIVE_STAFF',
} as const;

export type MemberAffiliationType = (typeof MemberAffiliationType)[keyof typeof MemberAffiliationType];

export function isMemberAffiliationType(value: unknown): value is MemberAffiliationType {
  return typeof value === 'string' &&
    (Object.values(MemberAffiliationType) as readonly string[]).includes(value);
}

/**
 * Multi-vínculo (2026-12-12): normaliza a lista de vínculos removendo repetidos e mantendo a ordem
 * (o primeiro é o vínculo principal, que vira o perfil padrão no login). `null` se vazia ou inválida.
 */
export function normalizeMemberAffiliationTypes(value: unknown): MemberAffiliationType[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const types: MemberAffiliationType[] = [];
  for (const item of value) {
    if (!isMemberAffiliationType(item)) return null;
    if (!types.includes(item)) types.push(item);
  }
  return types;
}
