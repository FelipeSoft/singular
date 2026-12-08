import type { PeopleManagementMemberLookup } from '../../../people-management/facades/member-lookup-contract';
import type { UserRole } from '../domain/user-role';
import type { UserRepository } from '../repositories/user-repository';

/** Spec §4.5.20 (ADR-028): sessão atual para o SPA restaurar o login depois de recarregar. */
export interface GetCurrentUserInput {
  actorUserId: string;
  actorMemberId: string | null;
  actorRole: UserRole;
  tokenExpiresAt: Date;
  correlationId: string;
}

export interface GetCurrentUserOutput {
  userId: string;
  memberId: string | null;
  email: string;
  fullName: string | null;
  role: UserRole;
  expiresAt: Date;
}

export interface GetCurrentUserUseCase {
  /** `null` quando a conta do token não existe mais: o controller responde o `401` genérico. */
  execute(input: GetCurrentUserInput): Promise<GetCurrentUserOutput | null>;
}

/**
 * Somente leitura: sem auditoria e sem `X-Idempotency-Key`. `memberId` e `role` vêm do token (é o que
 * autoriza as rotas); `email` vem do banco; `fullName`, do membro vinculado. Conta `INACTIVE` continua
 * respondendo até o token expirar (ADR-012).
 */
export class GetCurrentUserService implements GetCurrentUserUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly peopleManagementFacade: PeopleManagementMemberLookup,
  ) {}

  async execute(input: GetCurrentUserInput): Promise<GetCurrentUserOutput | null> {
    const user = await this.userRepository.findById(input.actorUserId);
    if (!user) return null;
    const member = await this.peopleManagementFacade.findMemberByUserId(user.userId, input.correlationId);
    return {
      userId: user.userId,
      memberId: input.actorMemberId,
      email: user.email,
      fullName: member?.fullName ?? null,
      role: input.actorRole,
      expiresAt: input.tokenExpiresAt,
    };
  }
}
