import './types';
import Fastify, { type FastifyInstance } from 'fastify';
import cookiePlugin from '@fastify/cookie';
import jwtPlugin from '@fastify/jwt';
import type { UserRepository } from '../domain/user-repository';
import type { PeopleManagementFacadeContract } from '../application/facades/people-management-facade';
import { IamQueryFacade } from '../application/facades/iam-query-facade';
import { FastifyJwtCodec, JwtTokenSignerFacade, type FastifyJwtInstanceLike } from '../infrastructure/facades/token-signer-facade';
import { CreateUserService } from '../application/services/create-user-service';
import { AuthenticateUserService } from '../application/services/authenticate-user-service';
import { UpdateCredentialsService } from '../application/services/update-credentials-service';
import { ActivateUserService, InactivateUserService } from '../application/services/change-user-status-service';
import { registerProblemDetails } from './problem-details';
import { registerIamRoutes, type CookieConfig } from './routes/iam-routes';
import { TokenSignerConfig } from '../application/facades/token-signer-facade';
import { createIamFacadeForBoundedContexts } from '../infrastructure/facades/iam-facade-use-case-adapter';

export const IAM_LOG_REDACTION_PATHS = [
  'req.headers.authorization', 'req.headers.cookie', "req.headers['set-cookie']", 'req.body.password',
  'req.body.plainPassword', 'req.body.currentPassword', 'req.body.newPassword', 'req.body.passwordHash',
  "res.headers['set-cookie']", 'password', 'plainPassword', 'currentPassword', 'newPassword', 'passwordHash', 'accessToken',
] as const;

export interface IamServerOptions {
  repository: UserRepository;
  peopleManagement: PeopleManagementFacadeContract;
  jwt: TokenSignerConfig & { secret: string };
  cookie?: Partial<CookieConfig>;
  logger?: boolean;
}

/** Composition root for the IAM HTTP slice. People Management remains an injected BC facade. */
export async function buildIamServer(options: IamServerOptions): Promise<FastifyInstance> {
  if (Buffer.byteLength(options.jwt.secret, 'utf8') < 32) throw new Error('JWT secret must contain at least 32 bytes.');
  const sameSite = options.cookie?.sameSite ?? (process.env.COOKIE_SAME_SITE === 'none' ? 'none' : 'lax');
  const secure = options.cookie?.secure ?? (process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production' || sameSite === 'none');
  if (sameSite === 'none' && !secure) throw new Error('SameSite=None requires Secure cookies.');
  const cookieDomain = options.cookie?.domain ?? process.env.AUTH_COOKIE_DOMAIN;
  const cookie: CookieConfig = {
    name: options.cookie?.name ?? process.env.AUTH_COOKIE_NAME ?? 'singular_session',
    sameSite,
    secure,
    path: options.cookie?.path ?? '/',
    ttlSeconds: options.cookie?.ttlSeconds ?? options.jwt.ttlSeconds,
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  };
  const app = Fastify({
    logger: options.logger === false ? false : { redact: { paths: [...IAM_LOG_REDACTION_PATHS], censor: '[Redacted]' } },
    disableRequestLogging: false,
  });
  registerProblemDetails(app);
  const query = new IamQueryFacade(options.repository);
  const updateCredentials = new UpdateCredentialsService(options.repository, query);
  const inactivateUser = new InactivateUserService(options.repository);
  const activateUser = new ActivateUserService(options.repository);
  app.decorate('iamFacade', createIamFacadeForBoundedContexts(options.repository, updateCredentials, inactivateUser, activateUser));
  await app.register(cookiePlugin);
  await app.register(async (instance) => {
    await instance.register(jwtPlugin, {
      secret: options.jwt.secret,
      sign: { iss: options.jwt.issuer, aud: options.jwt.audience },
      verify: { allowedIss: options.jwt.issuer, allowedAud: options.jwt.audience },
    });
    const codec = new FastifyJwtCodec(instance.jwt as unknown as FastifyJwtInstanceLike);
    const tokens = new JwtTokenSignerFacade(codec, { ttlSeconds: options.jwt.ttlSeconds, issuer: options.jwt.issuer, audience: options.jwt.audience });
    const services = {
      authenticate: new AuthenticateUserService(options.repository, options.peopleManagement, tokens),
      createUser: new CreateUserService(options.repository, query),
      updateCredentials, inactivateUser, activateUser, tokens,
    };
    await registerIamRoutes(instance, services, cookie);
  });
  return app;
}
