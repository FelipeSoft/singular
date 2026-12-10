import { paginationQueryProperties } from '../../../shared/http/pagination';

const uuidPattern = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

export const lessonIdParamsSchema = {
  type: 'object',
  required: ['lessonId'],
  additionalProperties: false,
  properties: {
    lessonId: { type: 'string', pattern: uuidPattern },
  },
} as const;

export const attendanceIdParamsSchema = {
  type: 'object',
  required: ['attendanceId'],
  additionalProperties: false,
  properties: {
    attendanceId: { type: 'string', pattern: uuidPattern },
  },
} as const;

export const absenceJustificationIdParamsSchema = {
  type: 'object',
  required: ['absenceJustificationId'],
  additionalProperties: false,
  properties: {
    absenceJustificationId: { type: 'string', pattern: uuidPattern },
  },
} as const;

export const recordAttendanceBodySchema = {
  type: 'object',
  required: ['records'],
  additionalProperties: false,
  properties: {
    records: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['memberId', 'status'],
        additionalProperties: false,
        properties: {
          memberId: { type: 'string', pattern: uuidPattern },
          status: {
            type: 'string',
            enum: ['PRESENT', 'ABSENT', 'PARTIAL_ABSENCE'],
          },
        },
      },
    },
  },
} as const;

export const updateAttendanceBodySchema = {
  type: 'object',
  required: ['status', 'reason'],
  additionalProperties: false,
  properties: {
    status: {
      type: 'string',
      enum: ['PRESENT', 'ABSENT', 'PARTIAL_ABSENCE'],
    },
    reason: {
      type: 'string',
      minLength: 1,
      pattern: '\\S',
    },
    specialAuthorization: {
      type: 'boolean',
    },
  },
} as const;

export const requestAbsenceJustificationBodySchema = {
  type: 'object',
  required: ['reason'],
  additionalProperties: false,
  properties: {
    reason: {
      type: 'string',
      minLength: 1,
      pattern: '\\S',
    },
    fileId: {
      anyOf: [{ type: 'string', pattern: uuidPattern }, { type: 'null' }],
    },
  },
} as const;

export const approveAbsenceJustificationBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    response: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
    },
  },
} as const;

export const rejectAbsenceJustificationBodySchema = {
  type: 'object',
  required: ['response'],
  additionalProperties: false,
  properties: {
    response: {
      type: 'string',
      minLength: 1,
      pattern: '\\S',
    },
  },
} as const;

export const listAttendancesQuerySchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    ...paginationQueryProperties,
    memberId: { type: 'string', pattern: uuidPattern },
    classroomGroupId: { type: 'string', pattern: uuidPattern },
    subjectId: { type: 'string', pattern: uuidPattern },
    lessonId: { type: 'string', pattern: uuidPattern },
    status: {
      type: 'string',
      enum: ['PENDING', 'PRESENT', 'ABSENT', 'PARTIAL_ABSENCE', 'EXCUSED_ABSENCE'],
    },
  },
} as const;

export const listAbsenceJustificationsQuerySchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    ...paginationQueryProperties,
    status: {
      type: 'string',
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
    },
    memberId: { type: 'string', pattern: uuidPattern },
    lessonId: { type: 'string', pattern: uuidPattern },
  },
} as const;