import {
  AcademicCatalogContract,
  GetAttendanceMinimumThresholdInput,
  GetAttendanceMinimumThresholdOutput,
  ValidateTeacherScopeInput,
  ValidateTeacherScopeOutput,
} from '../modules/academic-catalog/facades/academic-catalog-contract.js';
import { DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE } from '../modules/attendance-tracking/models/domain/attendance-policy.js';

export interface SeededTeacherScope {
  teacherId: string;
  classroomGroupId: string;
  subjectId: string;
}

export type AcademicCatalogFacadeCall =
  | { method: 'getAttendanceMinimumThreshold'; input: GetAttendanceMinimumThresholdInput }
  | { method: 'validateTeacherScope'; input: ValidateTeacherScopeInput };

export class StubAcademicCatalogFacade implements AcademicCatalogContract {
  private readonly thresholds = new Map<string, number>();
  private readonly teacherScopes: SeededTeacherScope[] = [];
  private readonly calls: AcademicCatalogFacadeCall[] = [];
  private injectedError: Error | null = null;

  public seedMinimumThreshold(params: {
    classroomGroupId?: string;
    subjectId?: string;
    minimumAttendancePercentage: number;
  }): void {
    const key = `${params.classroomGroupId ?? '*'}:${params.subjectId ?? '*'}`;
    this.thresholds.set(key, params.minimumAttendancePercentage);
  }

  public seedTeacherScope(scope: SeededTeacherScope): void {
    this.teacherScopes.push({ ...scope });
  }

  public clear(): void {
    this.thresholds.clear();
    this.teacherScopes.length = 0;
    this.calls.length = 0;
    this.injectedError = null;
  }

  public injectFailure(error: Error | null): void {
    this.injectedError = error;
  }

  public getRecordedCalls(): readonly AcademicCatalogFacadeCall[] {
    return this.calls.map((c) => ({ ...c, input: { ...c.input } }) as AcademicCatalogFacadeCall);
  }

  public async getAttendanceMinimumThreshold(
    input: GetAttendanceMinimumThresholdInput,
  ): Promise<GetAttendanceMinimumThresholdOutput> {
    this.calls.push({ method: 'getAttendanceMinimumThreshold', input: { ...input } });
    if (this.injectedError) {
      throw this.injectedError;
    }

    const specificKey = `${input.classroomGroupId ?? '*'}:${input.subjectId ?? '*'}`;
    const bySubjectKey = `*:${input.subjectId ?? '*'}`;
    const byGroupKey = `${input.classroomGroupId ?? '*'}:*`;
    const defaultKey = '*:*';

    const resolved =
      this.thresholds.get(specificKey) ??
      this.thresholds.get(bySubjectKey) ??
      this.thresholds.get(byGroupKey) ??
      this.thresholds.get(defaultKey) ??
      DEFAULT_MINIMUM_ATTENDANCE_PERCENTAGE;

    return {
      minimumAttendancePercentage: resolved,
    };
  }

  public async validateTeacherScope(
    input: ValidateTeacherScopeInput,
  ): Promise<ValidateTeacherScopeOutput> {
    this.calls.push({ method: 'validateTeacherScope', input: { ...input } });
    if (this.injectedError) {
      throw this.injectedError;
    }

    const teacherAssignments = this.teacherScopes.filter((s) => s.teacherId === input.teacherId);
    const allowedClassroomGroupIds = Array.from(
      new Set(teacherAssignments.map((s) => s.classroomGroupId)),
    );
    const allowedSubjectIds = Array.from(new Set(teacherAssignments.map((s) => s.subjectId)));

    if (teacherAssignments.length === 0) {
      return {
        hasAccess: false,
        allowedClassroomGroupIds: [],
        allowedSubjectIds: [],
      };
    }

    const matchesFilter = teacherAssignments.some((s) => {
      if (input.classroomGroupId && s.classroomGroupId !== input.classroomGroupId) {
        return false;
      }
      if (input.subjectId && s.subjectId !== input.subjectId) {
        return false;
      }
      return true;
    });

    return {
      hasAccess: matchesFilter,
      allowedClassroomGroupIds,
      allowedSubjectIds,
    };
  }
}