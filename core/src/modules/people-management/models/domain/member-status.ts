export const MemberStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
} as const;

export type MemberStatus = (typeof MemberStatus)[keyof typeof MemberStatus];
