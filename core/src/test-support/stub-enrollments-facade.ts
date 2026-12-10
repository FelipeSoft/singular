import {
  EnrollmentsContract,
  ValidateActiveStudentEnrollmentInput,
  ValidateActiveStudentEnrollmentOutput,
} from '../modules/enrollments/facades/enrollments-contract.js';

export interface SeededActiveEnrollment {
  enrollmentId: string;
  studentId: string;
  classroomGroupId: string;
  subjectIds: string[];
  status: 'PENDING' | 'ACTIVE' | 'LOCKED' | 'CANCELED' | 'COMPLETED' | 'FAILED';
}

export interface EnrollmentsFacadeCall {
  method: 'validateActiveStudentEnrollment';
  input: ValidateActiveStudentEnrollmentInput;
}

export class StubEnrollmentsFacade implements EnrollmentsContract {
  private readonly enrollments: SeededActiveEnrollment[] = [];
  private readonly calls: EnrollmentsFacadeCall[] = [];
  private injectedError: Error | null = null;

  public seedEnrollment(enrollment: SeededActiveEnrollment): void {
    this.enrollments.push({
      ...enrollment,
      subjectIds: [...enrollment.subjectIds],
    });
  }

  public clear(): void {
    this.enrollments.length = 0;
    this.calls.length = 0;
    this.injectedError = null;
  }

  public injectFailure(error: Error | null): void {
    this.injectedError = error;
  }

  public getRecordedCalls(): readonly EnrollmentsFacadeCall[] {
    return this.calls.map((c) => ({ ...c, input: { ...c.input } }));
  }

  public async validateActiveStudentEnrollment(
    input: ValidateActiveStudentEnrollmentInput,
  ): Promise<ValidateActiveStudentEnrollmentOutput> {
    this.calls.push({ method: 'validateActiveStudentEnrollment', input: { ...input } });
    if (this.injectedError) {
      throw this.injectedError;
    }

    const match = this.enrollments.find((e) => {
      if (e.status !== 'ACTIVE') {
        return false;
      }
      if (e.studentId !== input.studentId || e.classroomGroupId !== input.classroomGroupId) {
        return false;
      }
      if (input.subjectId && !e.subjectIds.includes(input.subjectId)) {
        return false;
      }
      return true;
    });

    if (!match) {
      return {
        isActive: false,
        enrollmentId: null,
      };
    }

    return {
      isActive: true,
      enrollmentId: match.enrollmentId,
    };
  }
}