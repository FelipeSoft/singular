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
