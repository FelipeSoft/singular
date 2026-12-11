export interface ValidateClassroomAndSubjectForLessonInput {
  classroomGroupId: string;
  subjectId: string;
  teacherId: string;
  correlationId: string;
}

export interface ValidateClassroomAndSubjectForLessonOutput {
  isValid: boolean;
  classroomStatus?: string;
  isTeacherAssigned?: boolean;
  reasons?: string[];
}

export interface ValidateTeacherScopeInput {
  teacherId: string;
  classroomGroupId?: string | null;
  subjectId?: string | null;
  correlationId: string;
  classroomGroupIds?: string[];
  subjectIds?: string[];
}

export interface ValidateTeacherScopeOutput {
  isValid: boolean;
  allowedClassroomGroupIds?: string[];
  allowedSubjectIds?: string[];
}

export class AcademicCatalogLessonConsumerFacade {
  private readonly lessonOfferings = new Map<
    string,
    {
      classroomStatus: string;
      assignedTeacherId: string | null;
      isValid?: boolean;
      reasons?: string[];
    }
  >();

  public readonly validateTeacherScopeCalls: ValidateTeacherScopeInput[] = [];

  setClassroomValidation(params: {
    isValid?: boolean;
    classroomStatus: string;
    isTeacherAssigned?: boolean;
    reasons?: string[];
    classroomGroupId?: string;
    subjectId?: string;
    assignedTeacherId?: string | null;
  }): void {
    const key = `${params.classroomGroupId ?? '*'}:${params.subjectId ?? '*'}`;
    this.lessonOfferings.set(key, {
      classroomStatus: params.classroomStatus,
      assignedTeacherId:
        params.assignedTeacherId !== undefined
          ? params.assignedTeacherId
          : params.isTeacherAssigned === false
            ? null
            : 'assigned-teacher',
      ...(params.isValid !== undefined && { isValid: params.isValid }),
      ...(params.reasons !== undefined && { reasons: [...params.reasons] }),
    });
  }

  async validateClassroomAndSubjectForLesson(
    input: ValidateClassroomAndSubjectForLessonInput,
  ): Promise<ValidateClassroomAndSubjectForLessonOutput> {
    const specific = this.lessonOfferings.get(`${input.classroomGroupId}:${input.subjectId}`);
    const wildcard = this.lessonOfferings.get('*:*');
    const entry = specific ?? wildcard;

    if (!entry) {
      return {
        isValid: true,
        classroomStatus: 'OPEN',
        isTeacherAssigned: true,
        reasons: [],
      };
    }

    const teacherMatches =
      entry.assignedTeacherId === null || entry.assignedTeacherId === 'assigned-teacher'
        ? entry.assignedTeacherId !== null
        : entry.assignedTeacherId === input.teacherId;
    const isValid =
      entry.isValid !== undefined
        ? entry.isValid
        : entry.classroomStatus !== 'CLOSED' && entry.classroomStatus !== 'CANCELED' && teacherMatches;

    return {
      isValid,
      classroomStatus: entry.classroomStatus,
      isTeacherAssigned: teacherMatches,
      reasons: entry.reasons ? [...entry.reasons] : [],
    };
  }

  async validateTeacherScope(
    input: ValidateTeacherScopeInput,
  ): Promise<ValidateTeacherScopeOutput> {
    this.validateTeacherScopeCalls.push({
      ...input,
      ...(input.classroomGroupIds !== undefined && {
        classroomGroupIds: [...input.classroomGroupIds],
      }),
      ...(input.subjectIds !== undefined && {
        subjectIds: [...input.subjectIds],
      }),
    });

    return {
      isValid: true,
    };
  }
}