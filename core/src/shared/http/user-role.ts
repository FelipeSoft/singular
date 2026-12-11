export const UserRole = {
  STUDENT: 'STUDENT',
  TEACHER: 'TEACHER',
  COORDINATOR: 'COORDINATOR',
  ADMINISTRATIVE_STAFF: 'ADMINISTRATIVE_STAFF',
} as const;

export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const USER_ROLES: readonly UserRole[] = Object.values(UserRole);

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}
