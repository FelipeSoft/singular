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
import type { AppConfig } from './shared/config';
import type { DrizzleDatabase } from './shared/drizzle-transaction';

export interface BootstrapDependencies {
  config: AppConfig;
  db: DrizzleDatabase;
  logger: Logger;
  /** Facade de People Management (stub tipado até o Step 5 do slice IAM). */
  peopleManagement: PeopleManagementMemberLookup;
  /** Facade de Lessons (stub que responde como a real até o BC Lessons existir, ADR-023/ADR-033). */
  lessons: LessonsTeacherScheduleLookup;
}

export interface Application {
  app: FastifyInstance;
  /** Facade pública do IAM, a ser injetada no People Management (spec §4.5.15). */
  iamFacade: IamFacade;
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
  const iamQueryFacade = new IamQueryFacade(userRepository);

  const createUser = new CreateUserService(userRepository, iamQueryFacade);
  const authenticateUser = new AuthenticateUserService(userRepository, deps.peopleManagement, tokenSigner);
  const updateCredentials = new UpdateCredentialsService(userRepository, iamQueryFacade);
  const inactivateUser = new InactivateUserService(userRepository, deps.peopleManagement, deps.lessons);
  const activateUser = new ActivateUserService(userRepository);
  const listUsers = new ListUsersService(userRepository);
  const getCurrentUser = new GetCurrentUserService(userRepository, deps.peopleManagement);
  const iamFacade = new IamFacade(userRepository, updateCredentials, inactivateUser, activateUser);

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
  });
  return { app, iamFacade };
}
