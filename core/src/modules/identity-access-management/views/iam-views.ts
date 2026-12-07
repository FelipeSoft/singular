import type { PaginatedResponse } from '../../../shared/http/pagination';
import type {
  AuthenticateUserOutput,
  CreateUserOutput,
  ListedUser,
  ListUsersOutput,
} from '../models/services';

/** Respostas HTTP do IAM (spec 03). Nunca expõem `passwordHash` nem o token no corpo. */
export interface LoginResponse {
  expiresIn: number;
  user: { userId: string; memberId: string | null; email: string; role: string };
}

export interface UserResponse {
  userId: string;
  email: string;
  role: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

/** Mantido por compatibilidade: o `201` de criação usa o mesmo formato de item da listagem. */
export type CreatedUserResponse = UserResponse;

export const toLoginResponse = (out: AuthenticateUserOutput): LoginResponse => ({
  expiresIn: out.expiresInSeconds,
  user: { userId: out.userId, memberId: out.memberId, email: out.email, role: out.role },
});

const toUserResponse = (out: CreateUserOutput | ListedUser): UserResponse => ({
  userId: out.userId,
  email: out.email,
  role: out.role,
  status: out.status,
  createdAt: out.createdAt.toISOString(),
  updatedAt: out.updatedAt.toISOString(),
});

export const toCreatedUserResponse = (out: CreateUserOutput): CreatedUserResponse => toUserResponse(out);

export const toUserListResponse = (out: ListUsersOutput): PaginatedResponse<UserResponse> => ({
  data: out.items.map(toUserResponse),
  meta: { page: out.page, limit: out.limit, total: out.total },
});
