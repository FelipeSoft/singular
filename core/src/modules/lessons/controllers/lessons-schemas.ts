import { paginationQueryProperties } from '../../../shared/http/pagination';

const UUID_PATTERN = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const DATE_PATTERN = '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
const TIME_PATTERN = '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$';

const uuid = { type: 'string', pattern: UUID_PATTERN } as const;
const dateStr = { type: 'string', pattern: DATE_PATTERN } as const;
const timeStr = { type: 'string', pattern: TIME_PATTERN } as const;
const roomSchema = {
  anyOf: [
    { type: 'string', maxLength: 60 },
    { type: 'null' },
  ],
} as const;

export const lessonIdParams = {
  type: 'object',
  required: ['lessonId'],
  additionalProperties: false,
  properties: {
    lessonId: uuid,
  },
} as const;

export const lessonFileParams = {
  type: 'object',
  required: ['lessonId', 'fileId'],
  additionalProperties: false,
  properties: {
    lessonId: uuid,
    fileId: uuid,
  },
} as const;

export const scheduleLessonSchema = {
  body: {
    type: 'object',
    required: [
      'classroomGroupId',
      'subjectId',
      'memberId',
      'content',
      'scheduledFor',
      'startTime',
      'endTime',
      'lessonDurationMinutes',
    ],
    additionalProperties: false,
    properties: {
      classroomGroupId: uuid,
      subjectId: uuid,
      memberId: uuid,
      content: { type: 'string', minLength: 1, maxLength: 4000 },
      scheduledFor: dateStr,
      startTime: timeStr,
      endTime: timeStr,
      lessonDurationMinutes: { type: 'integer', minimum: 1, maximum: 1440 },
      room: roomSchema,
    },
  },
} as const;

export const updateLessonSchema = {
  params: lessonIdParams,
  body: {
    type: 'object',
    additionalProperties: false,
    properties: {
      content: { type: 'string', minLength: 1, maxLength: 4000 },
      scheduledFor: dateStr,
      startTime: timeStr,
      endTime: timeStr,
      lessonDurationMinutes: { type: 'integer', minimum: 1, maximum: 1440 },
      room: roomSchema,
    },
  },
} as const;

export const attachLessonMaterialSchema = {
  params: lessonIdParams,
  body: {
    type: 'object',
    required: ['fileId'],
    additionalProperties: false,
    properties: {
      fileId: uuid,
    },
  },
} as const;

export const removeLessonMaterialSchema = {
  params: lessonFileParams,
} as const;

export const markLessonAsTaughtSchema = {
  params: lessonIdParams,
  body: {
    type: 'object',
    required: ['content'],
    additionalProperties: false,
    properties: {
      content: { type: 'string', minLength: 1, maxLength: 4000 },
    },
  },
} as const;

export const cancelLessonSchema = {
  params: lessonIdParams,
  body: {
    type: 'object',
    additionalProperties: false,
    properties: {
      reason: { anyOf: [{ type: 'string', maxLength: 1000 }, { type: 'null' }] },
    },
  },
} as const;

export const getLessonDetailsSchema = {
  params: lessonIdParams,
} as const;

export const removeLessonSchema = {
  params: lessonIdParams,
} as const;

export const listLessonsSchema = {
  querystring: {
    type: 'object',
    properties: {
      ...paginationQueryProperties,
      classroomGroupId: uuid,
      subjectId: uuid,
      memberId: uuid,
      status: { type: 'string', enum: ['SCHEDULED', 'TAUGHT', 'CANCELED'] },
      startDate: dateStr,
      endDate: dateStr,
    },
  },
} as const;