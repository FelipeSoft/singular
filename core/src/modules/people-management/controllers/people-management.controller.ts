import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createAuthenticator, requireRoles, type AccessTokenVerification } from '../../../shared/http/auth';
import { HttpProblemError } from '../../../shared/http/problem';
import { requireIdempotencyKey } from '../../../shared/http/idempotency';
import { parsePagination } from '../../../shared/http/pagination';
import { normalizeMemberAffiliationTypes, type MemberAffiliationType } from '../models/domain/member-affiliation-type';
import type {
  ChangeMemberAffiliationsUseCase,
  GetMemberUseCase,
  InactivateMemberUseCase,
  LinkUserToMemberUseCase,
  ListLinkableUsersUseCase,
  ListMembersUseCase,
  ReactivateMemberUseCase,
  RegisterMemberUseCase,
  UpdateMemberDetailsUseCase,
} from '../models/services';
import { toMemberListResponse, toMemberResponse } from '../views/people-management-views';
import {
  changeAffiliationsSchema,
  changeMemberStatusSchema,
  createMemberSchema,
  getMemberSchema,
  linkUserSchema,
  listLinkableUsersSchema,
  listMembersSchema,
  updateMemberSchema,
} from './people-management-schemas';

export interface PeopleManagementControllerDeps {
  registerMember: RegisterMemberUseCase;
  linkUserToMember: LinkUserToMemberUseCase;
  listLinkableUsers: ListLinkableUsersUseCase;
  updateMemberDetails: UpdateMemberDetailsUseCase;
  inactivateMember: InactivateMemberUseCase;
  reactivateMember: ReactivateMemberUseCase;
  getMember: GetMemberUseCase;
  listMembers: ListMembersUseCase;
  changeMemberAffiliations: ChangeMemberAffiliationsUseCase;
  tokenVerifier: AccessTokenVerification;
  cookieName: string;
}

const MANAGERS = ['ADMINISTRATIVE_STAFF', 'COORDINATOR'] as const;
const MEMBERS_READERS = ['ADMINISTRATIVE_STAFF', 'COORDINATOR', 'TEACHER', 'STUDENT'] as const;

function actor(request: FastifyRequest) {
  const principal = request.auth;
  if (!principal) throw HttpProblemError.unauthorized();
  return {
    actorUserId: principal.userId,
    actorRole: principal.role,
    actorMemberId: principal.memberId,
  };
}

function idempotencyKeyOf(request: FastifyRequest): string {
  if (!request.idempotencyKey) throw new Error('idempotencyKey hook not applied');
  return request.idempotencyKey;
}

export function registerPeopleManagementRoutes(app: FastifyInstance, deps: PeopleManagementControllerDeps): void {
  const authenticate = createAuthenticator(deps.tokenVerifier, deps.cookieName);

  app.post(
    '/api/v1/members',
    {
      schema: createMemberSchema,
      onRequest: [authenticate, requireRoles(MANAGERS, 'You do not have permission to register members.')],
      preValidation: [requireIdempotencyKey],
    },
    async (request, reply) => {
      const body = request.body as {
        userId: string | null;
        fullName: string;
        cpf: string;
        cnpj: string | null;
        phoneCountryCode: string;
        phoneAreaCode: string;
        phoneNumber: string;
        email: string;
        addressStreet: string;
        addressNumber: string;
        addressComplement: string | null;
        addressNeighborhood: string;
        addressCity: string;
        addressState: string;
        addressZipCode: string;
        addressCountry: string;
        memberAffiliationTypes: string[];
      };
      const memberAffiliationTypes = normalizeMemberAffiliationTypes(body.memberAffiliationTypes);
      if (!memberAffiliationTypes) {
        throw HttpProblemError.validation([{ field: 'memberAffiliationTypes', message: 'Invalid member affiliation types' }]);
      }
      const out = await deps.registerMember.execute({
        idempotencyKey: idempotencyKeyOf(request),
        userId: body.userId ? body.userId.toLowerCase() : null,
        fullName: body.fullName,
        cpf: body.cpf,
        cnpj: body.cnpj ?? null,
        phoneCountryCode: body.phoneCountryCode,
        phoneAreaCode: body.phoneAreaCode,
        phoneNumber: body.phoneNumber,
        email: body.email,
        addressStreet: body.addressStreet,
        addressNumber: body.addressNumber,
        addressComplement: body.addressComplement ?? null,
        addressNeighborhood: body.addressNeighborhood,
        addressCity: body.addressCity,
        addressState: body.addressState,
        addressZipCode: body.addressZipCode,
        addressCountry: body.addressCountry,
        memberAffiliationTypes,
        actorUserId: actor(request).actorUserId,
        correlationId: request.id,
      });
      const member = await deps.getMember.execute({
        memberId: out.memberId,
        actorUserId: actor(request).actorUserId,
        actorRole: actor(request).actorRole as 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF',
        actorMemberId: actor(request).actorMemberId,
        correlationId: request.id,
      });
      return reply.status(201).send(toMemberResponse(member.member));
    },
  );

  app.patch(
    '/api/v1/members/:memberId/link-user',
    {
      schema: linkUserSchema,
      onRequest: [authenticate, requireRoles(MANAGERS, 'You do not have permission to link users to members.')],
      preValidation: [requireIdempotencyKey],
    },
    async (request, reply) => {
      const { memberId } = request.params as { memberId: string };
      const body = request.body as { userId: string };
      const currentActor = actor(request);
      await deps.linkUserToMember.execute({
        idempotencyKey: idempotencyKeyOf(request),
        memberId: memberId.toLowerCase(),
        userId: body.userId.toLowerCase(),
        actorUserId: currentActor.actorUserId,
        actorRole: currentActor.actorRole as 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF',
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );

  app.put(
    '/api/v1/members/:memberId/affiliations',
    {
      schema: changeAffiliationsSchema,
      onRequest: [authenticate, requireRoles(MANAGERS, 'You do not have permission to change member affiliations.')],
      preValidation: [requireIdempotencyKey],
    },
    async (request, reply) => {
      const { memberId } = request.params as { memberId: string };
      const body = request.body as { memberAffiliationTypes: MemberAffiliationType[] };
      const currentActor = actor(request);
      const out = await deps.changeMemberAffiliations.execute({
        idempotencyKey: idempotencyKeyOf(request),
        memberId: memberId.toLowerCase(),
        memberAffiliationTypes: body.memberAffiliationTypes,
        actorUserId: currentActor.actorUserId,
        actorRole: currentActor.actorRole as MemberAffiliationType,
        correlationId: request.id,
      });
      return reply.status(200).send({
        memberId: out.memberId,
        memberAffiliationTypes: out.memberAffiliationTypes,
        revokedUserIds: out.revokedUserIds,
        updatedAt: out.updatedAt.toISOString(),
      });
    },
  );

  app.get(
    '/api/v1/members/:memberId/linkable-users',
    {
      schema: listLinkableUsersSchema,
      onRequest: [authenticate, requireRoles(MANAGERS, 'You do not have permission to view linkable user accounts.')],
    },
    async (request, reply) => {
      const { memberId } = request.params as { memberId: string };
      const query = request.query as { page?: string; limit?: string; search: string; role?: MemberAffiliationType };
      const { page, limit } = parsePagination(query);
      const currentActor = actor(request);
      const result = await deps.listLinkableUsers.execute({
        memberId: memberId.toLowerCase(),
        search: query.search,
        ...(query.role && { role: query.role }),
        page,
        limit,
        actorRole: currentActor.actorRole as 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF',
        correlationId: request.id,
      });
      return reply.status(200).send({
        data: result.items,
        meta: { page: result.page, limit: result.limit, total: result.total },
      });
    },
  );

  app.put(
    '/api/v1/members/:memberId',
    {
      schema: updateMemberSchema,
      onRequest: [authenticate],
      preValidation: [requireIdempotencyKey],
    },
    async (request, reply) => {
      const { memberId } = request.params as { memberId: string };
      const body = request.body as Record<string, unknown>;
      await deps.updateMemberDetails.execute({
        idempotencyKey: idempotencyKeyOf(request),
        memberId: memberId.toLowerCase(),
        actorUserId: actor(request).actorUserId,
        actorRole: actor(request).actorRole as 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF',
        actorMemberId: actor(request).actorMemberId,
        correlationId: request.id,
        ...(typeof body['syncEmailWithIam'] === 'boolean' && { syncEmailWithIam: body['syncEmailWithIam'] }),
        ...(body['fullName'] !== undefined && { fullName: String(body['fullName']) }),
        ...(body['cpf'] !== undefined && { cpf: String(body['cpf']) }),
        ...(body['cnpj'] !== undefined && { cnpj: body['cnpj'] as string | null }),
        ...(body['memberAffiliationType'] !== undefined && { memberAffiliationType: String(body['memberAffiliationType']) }),
        ...(body['phoneCountryCode'] !== undefined && { phoneCountryCode: String(body['phoneCountryCode']) }),
        ...(body['phoneAreaCode'] !== undefined && { phoneAreaCode: String(body['phoneAreaCode']) }),
        ...(body['phoneNumber'] !== undefined && { phoneNumber: String(body['phoneNumber']) }),
        ...(body['email'] !== undefined && { email: String(body['email']) }),
        ...(body['addressStreet'] !== undefined && { addressStreet: String(body['addressStreet']) }),
        ...(body['addressNumber'] !== undefined && { addressNumber: String(body['addressNumber']) }),
        ...(body['addressComplement'] !== undefined && { addressComplement: body['addressComplement'] as string | null }),
        ...(body['addressNeighborhood'] !== undefined && { addressNeighborhood: String(body['addressNeighborhood']) }),
        ...(body['addressCity'] !== undefined && { addressCity: String(body['addressCity']) }),
        ...(body['addressState'] !== undefined && { addressState: String(body['addressState']) }),
        ...(body['addressZipCode'] !== undefined && { addressZipCode: String(body['addressZipCode']) }),
        ...(body['addressCountry'] !== undefined && { addressCountry: String(body['addressCountry']) }),
      });
      return reply.status(204).send();
    },
  );

  const statusRoute = (
    path: 'inactivate' | 'reactivate',
    useCase: InactivateMemberUseCase | ReactivateMemberUseCase,
  ) => app.patch(
    `/api/v1/members/:memberId/${path}`,
    {
      schema: changeMemberStatusSchema,
      onRequest: [authenticate, requireRoles(MANAGERS, 'You do not have permission to change member status.')],
      preValidation: [requireIdempotencyKey],
    },
    async (request, reply) => {
      const { memberId } = request.params as { memberId: string };
      await useCase.execute({
        idempotencyKey: idempotencyKeyOf(request),
        memberId: memberId.toLowerCase(),
        actorUserId: actor(request).actorUserId,
        actorRole: actor(request).actorRole as 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF',
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );
  statusRoute('inactivate', deps.inactivateMember);
  statusRoute('reactivate', deps.reactivateMember);

  app.get(
    '/api/v1/members/:memberId',
    {
      schema: getMemberSchema,
      onRequest: [authenticate, requireRoles(MEMBERS_READERS, 'You do not have permission to view this member record.')],
    },
    async (request, reply) => {
      const { memberId } = request.params as { memberId: string };
      const principal = actor(request);
      if ((principal.actorRole === 'STUDENT' || principal.actorRole === 'TEACHER') &&
          principal.actorMemberId !== memberId.toLowerCase()) {
        throw HttpProblemError.forbidden('You do not have permission to view this member record.');
      }
      const out = await deps.getMember.execute({
        memberId: memberId.toLowerCase(),
        actorUserId: principal.actorUserId,
        actorRole: principal.actorRole as 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF',
        actorMemberId: principal.actorMemberId,
        correlationId: request.id,
      });
      return reply.status(200).send(toMemberResponse(out.member));
    },
  );

  app.get(
    '/api/v1/members',
    {
      schema: listMembersSchema,
      onRequest: [authenticate, requireRoles(MEMBERS_READERS, 'You do not have permission to view member records.')],
    },
    async (request, reply) => {
      const query = request.query as {
        page?: string;
        limit?: string;
        memberAffiliationType?: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
        status?: 'ACTIVE' | 'INACTIVE';
        search?: string;
      };
      const { page, limit } = parsePagination(query);
      const principal = actor(request);
      if (principal.actorRole === 'STUDENT' || principal.actorRole === 'TEACHER') {
        if (!principal.actorMemberId) return reply.status(200).send({ data: [], meta: { page, limit, total: 0 } });
        const out = await deps.getMember.execute({
          memberId: principal.actorMemberId,
          actorUserId: principal.actorUserId,
          actorRole: principal.actorRole as 'STUDENT' | 'TEACHER',
          actorMemberId: principal.actorMemberId,
          correlationId: request.id,
        });
        return reply.status(200).send({
          data: [toMemberResponse(out.member)],
          meta: { page: 1, limit, total: 1 },
        });
      }
      const out = await deps.listMembers.execute({
        page,
        limit,
        ...(query.memberAffiliationType && { memberAffiliationType: query.memberAffiliationType }),
        ...(query.status && { status: query.status }),
        ...(query.search !== undefined && { search: query.search }),
        correlationId: request.id,
      });
      return reply.status(200).send(toMemberListResponse(out));
    },
  );
}
