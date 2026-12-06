export type UserRole =
  | 'STUDENT'
  | 'TEACHER'
  | 'COORDINATOR'
  | 'ADMINISTRATIVE_STAFF'

export interface AuthUser {
  userId: string
  memberId: string | null
  email: string
  role: UserRole
}