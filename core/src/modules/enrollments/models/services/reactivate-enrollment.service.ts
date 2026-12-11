import type { AcademicCatalogClassroomEnrollmentContract } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentStatus } from '../domain/enrollment-status';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentRepository } from '../repositories/enrollment-repository';
import { reserveEnrollmentSeat } from './classroom-enrollment.service';
import type { EnrollmentCommandInput, EnrollmentCommandService } from './enrollment-command.service';

export type ReactivateEnrollmentInput = EnrollmentCommandInput;
export interface ReactivateEnrollmentOutput {
  enrollmentId: string;
  status: EnrollmentStatus;
  statusReason: string | null;
}

export class ReactivateEnrollmentService {
  constructor(private readonly commands: EnrollmentCommandService,
    private readonly repository: EnrollmentRepository,
    private readonly academicCatalogFacade: Pick<AcademicCatalogClassroomEnrollmentContract, 'getClassroomSeatState' | 'reserveClassroomSeat'>) {}

  async execute(input: ReactivateEnrollmentInput, transaction?: TransactionContext): Promise<ReactivateEnrollmentOutput> {
    const { snapshot } = await this.commands.execute(input, {
      commandType: 'reactivate', primaryEvent: 'EnrollmentActivated',
      update: async (enrollment, tx) => {
        enrollment.reactivate();
        const { studentId, classroomGroupId, sortKey } = enrollment;
        if (await this.repository.findActiveOrPendingByStudentAndTerm(studentId, classroomGroupId, sortKey, tx)) {
          throw EnrollmentsDomainError.duplicateEnrollmentInTerm(studentId, classroomGroupId, sortKey);
        }
        await reserveEnrollmentSeat(this.academicCatalogFacade, enrollment, input, tx, true);
      },
    }, transaction);
    return { enrollmentId: snapshot.enrollmentId, status: snapshot.status, statusReason: snapshot.statusReason };
  }
}
