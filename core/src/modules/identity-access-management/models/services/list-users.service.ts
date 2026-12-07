import { UserAccessPolicy } from '../domain/user-access-policy';
import type { UserRole } from '../domain/user-role';
import type { UserStatus } from '../domain/user-status';
import type { UserRepository, UserSummary } from '../repositories/user-repository';

/** GET /api/v1/users: paginação `page`/`limit` no padrão das listagens da spec 03. */
export interface ListUsersServiceInput {
  page: number;
  limit: number;
  role?: UserRole;
  status?: UserStatus;
  search?: string;
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
}

/** Conta como exposta pela listagem (sem `passwordHash`). */
export type ListedUser = UserSummary;

export interface ListUsersOutput {
  items: ListedUser[];
  page: number;
  limit: number;
  total: number;
}

export interface ListUsersUseCase {
  execute(input: ListUsersServiceInput): Promise<ListUsersOutput>;
}

export class ListUsersService implements ListUsersUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  async execute(input: ListUsersServiceInput): Promise<ListUsersOutput> {
    UserAccessPolicy.assertCanList(input.actorRole);

    const search = input.search?.trim().toLowerCase();
    const { items, total } = await this.userRepository.findPage({
      page: input.page,
      limit: input.limit,
      ...(input.role && { role: input.role }),
      ...(input.status && { status: input.status }),
      ...(search && { search }),
    });
    return { items, page: input.page, limit: input.limit, total };
  }
}
