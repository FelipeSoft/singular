import type { UserRole } from './user-role';
import type { UserStatus } from './user-status';

/** Snapshot do agregado `User` (spec §4.5.2). */
export interface UserProps {
  userId: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}
