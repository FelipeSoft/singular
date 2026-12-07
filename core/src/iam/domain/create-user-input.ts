import type { UserRole } from './user-role';

/** DTO de domínio (spec §4.5.3). Não confundir com o DTO do CreateUserService (§4.5.6). */
export interface CreateUserInput {
  email: string;
  plainPassword: string;
  role: UserRole;
}
