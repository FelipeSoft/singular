import type { AcademicCatalogClassroomEnrollmentContract } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentStatus } from '../domain/enrollment-status';
import { reserveEnrollmentSeat } from './classroom-enrollment.service';
import type { EnrollmentCommandInput, EnrollmentCommandService } from './enrollment-command.service';

export type ActivateEnrollmentInput = EnrollmentCommandInput;
export interface ActivateEnrollmentOutput {
  enrollmentId: string;
  status: EnrollmentStatus;
  classroomGroupId: string;
  classroomVersion: number;
}

export class ActivateEnrollmentService {
  constructor(private readonly commands: EnrollmentCommandService,
    private readonly academicCatalogFacade: Pick<AcademicCatalogClassroomEnrollmentContract, 'getClassroomSeatState' | 'reserveClassroomSeat'>) {}

  async execute(input: ActivateEnrollmentInput, transaction?: TransactionContext): Promise<ActivateEnrollmentOutput> {
    const { snapshot, classroomVersion } = await this.commands.execute(input, {
      commandType: 'activate', primaryEvent: 'EnrollmentActivated',
      update: (enrollment, tx) => {
        enrollment.activate();
        return reserveEnrollmentSeat(this.academicCatalogFacade, enrollment, input, tx);
      },
    }, transaction);
    if (classroomVersion === undefined) throw new Error('Missing reserved classroom version');
    return { enrollmentId: snapshot.enrollmentId, status: snapshot.status, classroomGroupId: snapshot.classroomGroupId, classroomVersion };
  }
}
