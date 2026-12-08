import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { buildApp } from './app';
import { IamFacade } from './modules/identity-access-management/facades/iam-facade';
import { IamQueryFacade } from './modules/identity-access-management/facades/iam-query-facade';
import { AccessTokenVerifier } from './modules/identity-access-management/facades/access-token-verifier';
import { TokenSignerFacade } from './modules/identity-access-management/facades/token-signer-facade';
import { configurePasswordHasher } from './modules/identity-access-management/models/domain/password-hasher';
import { DrizzleORMUserRepository } from './modules/identity-access-management/models/repositories/drizzle-user-repository';
import {
  ActivateUserService,
  AuthenticateUserService,
  CreateUserService,
  GetCurrentUserService,
  InactivateUserService,
  ListUsersService,
  UpdateCredentialsService,
} from './modules/identity-access-management/models/services';
import type { LessonsTeacherScheduleLookup } from './modules/lessons/facades/teacher-schedule-contract';
import type { PeopleManagementMemberLookup } from './modules/people-management/facades/member-lookup-contract';
import { PeopleManagementFacade } from './modules/people-management/facades/people-management-facade';
import { PeopleQueryFacade } from './modules/people-management/facades/people-query-facade';
import { MemberStatus } from './modules/people-management/models/domain/member-status';
import { DrizzleORMMemberRepository } from './modules/people-management/models/repositories/drizzle-member-repository';
import {
  ChangeMemberStatusService,
  GetMemberService,
  LinkUserToMemberService,
  ListMembersService,
  RegisterMemberService,
  UpdateMemberDetailsService,
} from './modules/people-management/models/services';
import type { AppConfig } from './shared/config';
import type { DrizzleDatabase } from './shared/drizzle-transaction';

export interface BootstrapDependencies {
  config: AppConfig;
  db: DrizzleDatabase;
  logger: Logger;
  /** Costura com o Lessons (ADR-023): stub em `server.ts` até o slice Lessons existir. */
  lessons: LessonsTeacherScheduleLookup;
  /**
   * Só para testes HTTP do IAM: substitui a `PeopleManagementFacade` real que o IAM usa no login e no
   * `/auth/me`. Em produção fica vazio e o IAM consulta os membros de verdade.
   */
  peopleManagementOverride?: PeopleManagementMemberLookup;
}

export interface Application {
  app: FastifyInstance;
  /** Facade pública do IAM, injetada no People Management (spec §4.5.15). */
  iamFacade: IamFacade;
  peopleManagementFacade: PeopleManagementFacade;
}

/**
 * Raiz de composição (DI manual, sem container). É o único lugar que conhece as implementações
 * concretas: lê a configuração já validada, instancia repositórios, services, facades e rotas.
 */
export async function bootstrap(deps: BootstrapDependencies): Promise<Application> {
  const { config, db } = deps;
  configurePasswordHasher(config.passwordHasher);

  const tokenConfig = {
    secret: config.jwt.secret,
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
    ttlSeconds: config.jwt.expiresInSeconds,
  };
  const tokenSigner = new TokenSignerFacade(tokenConfig);
  const tokenVerifier = new AccessTokenVerifier(tokenConfig);

  const userRepository = new DrizzleORMUserRepository(db);
  const memberRepository = new DrizzleORMMemberRepository(db);
  const peopleManagementFacade = new PeopleManagementFacade(memberRepository);
  const memberLookup = deps.peopleManagementOverride ?? peopleManagementFacade;
  const iamQueryFacade = new IamQueryFacade(userRepository);

  const createUser = new CreateUserService(userRepository, iamQueryFacade);
  const authenticateUser = new AuthenticateUserService(userRepository, memberLookup, tokenSigner);
  const updateCredentials = new UpdateCredentialsService(userRepository, iamQueryFacade);
  const inactivateUser = new InactivateUserService(userRepository);
  const activateUser = new ActivateUserService(userRepository);
  const listUsers = new ListUsersService(userRepository);
  const getCurrentUser = new GetCurrentUserService(userRepository, memberLookup);
  const iamFacade = new IamFacade(userRepository, updateCredentials, inactivateUser, activateUser);

  const peopleQueryFacade = new PeopleQueryFacade(memberRepository);
  const people = {
    registerMember: new RegisterMemberService(memberRepository, peopleQueryFacade, iamFacade),
    linkUserToMember: new LinkUserToMemberService(memberRepository, iamFacade),
    updateMemberDetails: new UpdateMemberDetailsService(memberRepository, peopleQueryFacade, iamFacade),
    inactivateMember: new ChangeMemberStatusService(memberRepository, iamFacade, deps.lessons, MemberStatus.INACTIVE),
    reactivateMember: new ChangeMemberStatusService(memberRepository, iamFacade, deps.lessons, MemberStatus.ACTIVE),
    getMember: new GetMemberService(memberRepository),
    listMembers: new ListMembersService(memberRepository),
    tokenVerifier,
    cookieName: config.cookie.name,
  };

  const app = await buildApp({
    logger: deps.logger,
    corsOrigins: config.corsOrigins,
    healthCheck: async () => {
      await db.execute(sql`select 1`);
    },
    iam: {
      createUser,
      authenticateUser,
      updateCredentials,
      inactivateUser,
      activateUser,
      listUsers,
      getCurrentUser,
      tokenVerifier,
      cookie: config.cookie,
    },
    people,
  });
  return { app, iamFacade, peopleManagementFacade };
}
