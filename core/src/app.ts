import Fastify, { type FastifyInstance } from 'fastify';
import { installProblemHandlers } from './shared/http/error-handler';
import {
  registerLessonsRoutes,
  type LessonsControllerDeps,
} from './modules/lessons/controllers/lessons.controller';

export interface AppDependencies {
  lessons: LessonsControllerDeps;
}

export function buildApp(deps: AppDependencies): FastifyInstance {
  const app = Fastify({
    logger: false,
  });

  installProblemHandlers(app);
  registerLessonsRoutes(app, deps.lessons);

  return app;
}