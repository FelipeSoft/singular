/** Spec §4.4.5. Os valores coincidem 1:1 com `UserRole` do IAM (ADR-018). */
export const MemberAffiliationType = {
  STUDENT: 'STUDENT',
  TEACHER: 'TEACHER',
  COORDINATOR: 'COORDINATOR',
  ADMINISTRATIVE_STAFF: 'ADMINISTRATIVE_STAFF',
} as const;

export type MemberAffiliationType = (typeof MemberAffiliationType)[keyof typeof MemberAffiliationType];

export const MEMBER_AFFILIATION_TYPES: readonly MemberAffiliationType[] = Object.values(MemberAffiliationType);

export function isMemberAffiliationType(value: unknown): value is MemberAffiliationType {
  return typeof value === 'string' && (MEMBER_AFFILIATION_TYPES as readonly string[]).includes(value);
}
