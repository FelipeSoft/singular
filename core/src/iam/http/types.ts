import type { UserRole } from '../domain/user-role';
import type { IamFacadeContract } from '../application/facades/iam-facade';

declare module 'fastify' {
  interface FastifyInstance {
    iamFacade: IamFacadeContract;
  }
  interface FastifyRequest {
    iamPrincipal: { userId: string; memberId: string | null; role: UserRole; correlationId: string } | null;
  }
}
