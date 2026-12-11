import { paginationQueryProperties } from '../../../shared/http/pagination';
import { EnrollmentLockRequestStatus } from '../models/domain/enrollment-lock-request-status';
import { EnrollmentStatus } from '../models/domain/enrollment-status';

const uuidV7 = { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' } as const;
export const maxSortKey = 2_147_483_647;
const sortKey = { type: 'integer', minimum: 1, maximum: maxSortKey } as const;
const subjectIds = { type: 'array', items: uuidV7, minItems: 1, uniqueItems: true } as const;
const nullableText = { type: ['string', 'null'] } as const;

function object(properties: object, required: string[] = []) {
  return { type: 'object', additionalProperties: false, properties, required } as const;
}

export const enrollmentParams = object({ enrollmentId: uuidV7 }, ['enrollmentId']);
export const createEnrollmentSchema = {
  body: object({ studentId: uuidV7, courseId: uuidV7, classroomGroupId: uuidV7, sortKey, subjectIds },
    ['studentId', 'courseId', 'classroomGroupId', 'sortKey', 'subjectIds']),
};

export const updateSubjectsSchema = { params: enrollmentParams, body: object({ subjectIds }, ['subjectIds']) };
export const lockEnrollmentSchema = { params: enrollmentParams, body: object({ reason: nullableText }) };
export const cancelEnrollmentSchema = { params: enrollmentParams, body: object({ reason: { type: 'string' } }, ['reason']) };
export const concludeEnrollmentSchema = {
  params: enrollmentParams, body: object({ outcome: { type: 'string', enum: ['COMPLETED', 'FAILED'] } }, ['outcome']),
};

export const requestLockSchema = { params: enrollmentParams, body: object({ reason: { type: 'string' } }, ['reason']) };
export const approveLockSchema = { params: enrollmentParams, body: object({ response: nullableText }) };
export const rejectLockSchema = { params: enrollmentParams, body: object({ response: { type: 'string' } }, ['response']) };

export const listEnrollmentsSchema = {
  querystring: {
    type: 'object',
    properties: {
      ...paginationQueryProperties,
      studentId: uuidV7,
      classroomGroupId: uuidV7,
      status: { type: 'string', enum: Object.values(EnrollmentStatus) },
      lockRequestStatus: { type: 'string', enum: Object.values(EnrollmentLockRequestStatus) },
      sortKey: { type: 'string' },
    },
  },
};
