import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { bootstrap, type EnrollmentDependencies } from "./bootstrap";
import type { LessonsTeacherScheduleLookup } from "./modules/lessons/facades/teacher-schedule-contract";
import type { PeopleManagementMemberLookup } from "./modules/people-management/facades/member-lookup-contract";
import { loadConfig } from "./shared/config";
import { createLogger } from "./shared/logger";
import { DependencyUnavailableError } from "./shared/errors";

/**
 * TODO(step5): trocar pela `PeopleManagementFacade` real. Até lá nenhum usuário tem membro vinculado,
 * então o JWT sai com `memberId = null` (comportamento já previsto na spec).
 */
const unlinkedMembers: PeopleManagementMemberLookup = {
  findMemberByUserId: async () => null,
};

/**
 * TODO(lessons): trocar pela `LessonsFacade` real (ADR-023). Responde como a Facade responderia hoje:
 * sem o BC Lessons não existe aula agendada, então nenhum professor fica bloqueado na inativação.
 */
const noScheduledLessons: LessonsTeacherScheduleLookup = {
  hasScheduledLessonsForTeacher: async () => ({
    hasBlockingScheduledLessons: false,
    scheduledLessonCount: 0,
    scheduledLessonIds: [],
  }),
};

function unavailable(dependency: string): () => Promise<never> {
  return async () => {
    throw new DependencyUnavailableError(dependency);
  };
}

const noAcademicCatalog = unavailable("Academic Catalog");
const noAttendanceTracking = unavailable("Attendance Tracking");
const noEnrollmentLessons = unavailable("Lessons");
const noEnrollmentPeople = unavailable("People Management");

// TODO(step5): inject the real providers here once their enrollment contracts are implemented.
const enrollmentDependencies: EnrollmentDependencies = {
  academicCatalog: {
    validateEnrollmentSelection: noAcademicCatalog,
    getClassroomSeatState: noAcademicCatalog,
    reserveClassroomSeat: noAcademicCatalog,
    releaseClassroomSeat: noAcademicCatalog,
    getTermMinimumRequirements: noAcademicCatalog,
  },
  attendanceTracking: {
    evaluateEnrollmentAttendanceClosure: noAttendanceTracking,
    synchronizeEnrollmentSubjects: noAttendanceTracking,
  },
  lessons: { hasScheduledLessonsForEnrollment: noEnrollmentLessons },
  peopleManagement: {
    getMemberContacts: noEnrollmentPeople,
    validateMemberForEnrollment: noEnrollmentPeople,
    validateStudentMembership: noEnrollmentPeople,
  },
};

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.logLevel });
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  pool.on("error", (error) =>
    logger.error({ err: error }, "idle database client error"),
  );
  const db = drizzle(pool);

  const { app } = await bootstrap({
    config,
    db,
    logger,
    peopleManagement: unlinkedMembers,
    lessons: noScheduledLessons,
    enrollments: enrollmentDependencies,
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "shutting down");
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  // Falhas de configuração/startup: mensagem objetiva e sem valores sensíveis.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
