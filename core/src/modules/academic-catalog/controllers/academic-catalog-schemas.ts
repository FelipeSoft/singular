import { paginationQueryProperties } from '../../../shared/http/pagination';

const UUID_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

const SCHEDULE_SLOT_PATTERN =
  '^(SEG|TER|QUA|QUI|SEX|SAB) ([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$';

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;

export const courseIdParams = {
  type: 'object',
  required: ['courseId'],
  properties: { courseId: { type: 'string', pattern: UUID_PATTERN } },
} as const;

export const subjectParams = {
  type: 'object',
  required: ['courseId', 'subjectId'],
  properties: {
    courseId: { type: 'string', pattern: UUID_PATTERN },
    subjectId: { type: 'string', pattern: UUID_PATTERN },
  },
} as const;

export const classroomGroupIdParams = {
  type: 'object',
  required: ['classroomGroupId'],
  properties: { classroomGroupId: { type: 'string', pattern: UUID_PATTERN } },
} as const;

export const classroomOfferingParams = {
  type: 'object',
  required: ['classroomGroupId', 'subjectId'],
  properties: {
    classroomGroupId: { type: 'string', pattern: UUID_PATTERN },
    subjectId: { type: 'string', pattern: UUID_PATTERN },
  },
} as const;

export const createCourseSchema = {
  body: {
    type: 'object',
    required: ['name'],
    additionalProperties: false,
    properties: {
      name: text(200),
      description: { anyOf: [{ type: 'string', maxLength: 2000 }, { type: 'null' }] },
    },
  },
} as const;

export const updateCourseDetailsSchema = {
  params: courseIdParams,
  body: {
    type: 'object',
    required: ['name'],
    additionalProperties: false,
    properties: {
      name: text(200),
      description: { anyOf: [{ type: 'string', maxLength: 2000 }, { type: 'null' }] },
    },
  },
} as const;

export const courseStatusParamsSchema = {
  params: courseIdParams,
} as const;

export const addCourseSubjectSchema = {
  params: courseIdParams,
  body: {
    type: 'object',
    required: ['name', 'workloadHours', 'sortKey'],
    additionalProperties: false,
    properties: {
      name: text(200),
      workloadHours: { type: 'integer', minimum: 1, maximum: 10000 },
      credits: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] },
      sortKey: { type: 'integer', minimum: 1, maximum: 100 },
      prerequisiteSubjectIds: {
        type: 'array',
        items: { type: 'string', pattern: UUID_PATTERN },
      },
    },
  },
} as const;

export const updateCourseSubjectPrerequisitesSchema = {
  params: subjectParams,
  body: {
    type: 'object',
    required: ['prerequisiteSubjectIds'],
    additionalProperties: false,
    properties: {
      prerequisiteSubjectIds: {
        type: 'array',
        items: { type: 'string', pattern: UUID_PATTERN },
      },
    },
  },
} as const;

export const removeCourseSubjectSchema = {
  params: subjectParams,
} as const;

export const listCoursesSchema = {
  querystring: {
    type: 'object',
    properties: {
      ...paginationQueryProperties,
      status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
      search: { type: 'string', maxLength: 255 },
    },
  },
} as const;

export const getCourseSchema = {
  params: courseIdParams,
} as const;

export const createClassroomGroupSchema = {
  body: {
    type: 'object',
    required: ['courseId', 'academicTerm', 'sortKey', 'maxCapacity'],
    additionalProperties: false,
    properties: {
      courseId: { type: 'string', pattern: UUID_PATTERN },
      academicTerm: text(40),
      sortKey: { type: 'integer', minimum: 1, maximum: 100 },
      maxCapacity: { type: 'integer', minimum: 1, maximum: 5000 },
    },
  },
} as const;

export const offerClassroomSubjectSchema = {
  params: classroomGroupIdParams,
  body: {
    type: 'object',
    required: ['subjectId', 'teacherId', 'scheduleSlot'],
    additionalProperties: false,
    properties: {
      subjectId: { type: 'string', pattern: UUID_PATTERN },
      teacherId: { type: 'string', pattern: UUID_PATTERN },
      scheduleSlot: { type: 'string', pattern: SCHEDULE_SLOT_PATTERN, maxLength: 100 },
    },
  },
} as const;

export const assignClassroomTeacherSchema = {
  params: classroomOfferingParams,
  body: {
    type: 'object',
    required: ['teacherId'],
    additionalProperties: false,
    properties: {
      teacherId: { type: 'string', pattern: UUID_PATTERN },
    },
  },
} as const;

export const classroomGroupLifecycleSchema = {
  params: classroomGroupIdParams,
} as const;

export const listClassroomGroupsSchema = {
  querystring: {
    type: 'object',
    properties: {
      ...paginationQueryProperties,
      courseId: { type: 'string', pattern: UUID_PATTERN },
      academicTerm: { type: 'string', maxLength: 40 },
      status: { type: 'string', enum: ['OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELED'] },
    },
  },
} as const;

export const getClassroomGroupSchema = {
  params: classroomGroupIdParams,
} as const;