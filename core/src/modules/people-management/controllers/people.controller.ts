import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createAuthenticator, type AccessTokenVerification } from '../../../shared/http/auth';
import { HttpProblemError } from '../../../shared/http/problem';
import { requireIdempotencyKey } from '../../../shared/http/idempotency';
import { parsePagination } from '../../../shared/http/pagination';
import { isMemberAffiliationType, type MemberAffiliationType } from '../models/domain/member-affiliation-type';
import type { CreateMemberInput, MemberDetailsChanges } from '../models/domain/member-props';
import type { MemberStatus } from '../models/domain/member-status';
import type {
  ChangeMemberStatusUseCase,
  GetMemberUseCase,
  LinkUserToMemberUseCase,
  ListMembersUseCase,
  MemberActor,
  RegisterMemberUseCase,
  UpdateMemberDetailsUseCase,
} from '../models/services';
import { toMemberListResponse, toMemberResponse } from '../views/people-views';
import {
  linkUserSchema,
  listMembersSchema,
  memberByIdSchema,
  registerMemberSchema,
  updateMemberSchema,
} from './people-schemas';

export interface PeopleControllerDeps {
  registerMember: RegisterMemberUseCase;
  linkUserToMember: LinkUserToMemberUseCase;
  updateMemberDetails: UpdateMemberDetailsUseCase;
  inactivateMember: ChangeMemberStatusUseCase;
  reactivateMember: ChangeMemberStatusUseCase;
  getMember: GetMemberUseCase;
  listMembers: ListMembersUseCase;
  tokenVerifier: AccessTokenVerification;
  cookieName: string;
}

/** Campos anuláveis podem vir omitidos; os demais o schema já exige. */
type RegisterMemberBody = Omit<CreateMemberInput, 'userId' | 'cnpj' | 'addressComplement'> & {
  userId?: string | null;
  cnpj?: string | null;
  addressComplement?: string | null;
};

/** O RBAC fica nos serviços (ADR-014 por vínculo do alvo); aqui só a identidade do ator. */
function actor(request: FastifyRequest): MemberActor {
  const principal = request.auth;
  if (!principal || !isMemberAffiliationType(principal.role)) throw HttpProblemError.unauthorized();
  return {
    actorUserId: principal.userId,
    actorRole: principal.role,
    actorMemberId: principal.memberId,
    correlationId: request.id,
  };
}

const idempotencyKeyOf = (request: FastifyRequest): string => {
  if (!request.idempotencyKey) throw new Error('idempotencyKey hook not applied');
  return request.idempotencyKey;
};

const memberIdOf = (request: FastifyRequest): string => (request.params as { memberId: string }).memberId.toLowerCase();

/** Rotas REST do BC People Management (spec 03 §People Management). Sem lógica de negócio. */
export function registerPeopleRoutes(app: FastifyInstance, deps: PeopleControllerDeps): void {
  const authenticate = createAuthenticator(deps.tokenVerifier, deps.cookieName);
  const write = { onRequest: [authenticate], preValidation: [requireIdempotencyKey] };

  app.get(
    '/api/v1/members',
    { schema: listMembersSchema, onRequest: [authenticate] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const query = request.query as {
        page?: string;
        limit?: string;
        memberAffiliationType?: MemberAffiliationType;
        status?: MemberStatus;
        search?: string;
      };
      const { page, limit } = parsePagination(query);
      const out = await deps.listMembers.execute({
        page,
        limit,
        ...(query.memberAffiliationType && { memberAffiliationType: query.memberAffiliationType }),
        ...(query.status && { status: query.status }),
        ...(query.search !== undefined && { search: query.search }),
        ...actor(request),
      });
      return reply.status(200).send(toMemberListResponse(out));
    },
  );

  app.get(
    '/api/v1/members/:memberId',
    { schema: memberByIdSchema, onRequest: [authenticate] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const out = await deps.getMember.execute({ memberId: memberIdOf(request), ...actor(request) });
      return reply.status(200).header('cache-control', 'no-store').send(toMemberResponse(out));
    },
  );

  app.post(
    '/api/v1/members',
    { schema: registerMemberSchema, ...write },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as RegisterMemberBody;
      const out = await deps.registerMember.execute({
        ...body,
        userId: body.userId ? body.userId.toLowerCase() : null,
        cnpj: body.cnpj ?? null,
        addressComplement: body.addressComplement ?? null,
        idempotencyKey: idempotencyKeyOf(request),
        ...actor(request),
      });
      return reply.status(201).send(toMemberResponse(out));
    },
  );

  app.patch(
    '/api/v1/members/:memberId/link-user',
    { schema: linkUserSchema, ...write },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { userId } = request.body as { userId: string };
      await deps.linkUserToMember.execute({
        memberId: memberIdOf(request),
        userId: userId.toLowerCase(),
        idempotencyKey: idempotencyKeyOf(request),
        ...actor(request),
      });
      return reply.status(204).send();
    },
  );

  app.put(
    '/api/v1/members/:memberId',
    { schema: updateMemberSchema, ...write },
    async (request: FastifyRequest, reply: FastifyReply) => {
      await deps.updateMemberDetails.execute({
        memberId: memberIdOf(request),
        changes: request.body as MemberDetailsChanges,
        idempotencyKey: idempotencyKeyOf(request),
        ...actor(request),
      });
      return reply.status(204).send();
    },
  );

  const statusRoute = (path: 'inactivate' | 'reactivate', useCase: ChangeMemberStatusUseCase) =>
    app.patch(
      `/api/v1/members/:memberId/${path}`,
      { schema: memberByIdSchema, ...write },
      async (request: FastifyRequest, reply: FastifyReply) => {
        await useCase.execute({
          memberId: memberIdOf(request),
          idempotencyKey: idempotencyKeyOf(request),
          ...actor(request),
        });
        return reply.status(204).send();
      },
    );
  statusRoute('inactivate', deps.inactivateMember);
  statusRoute('reactivate', deps.reactivateMember);
}
