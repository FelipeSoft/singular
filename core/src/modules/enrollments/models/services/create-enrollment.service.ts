import type { AcademicCatalogClassroomEnrollmentContract } from '../../../academic-catalog/facades/classroom-enrollment-contract';
import type { PeopleManagementEnrollmentContract } from '../../../people-management/facades/enrollment-member-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { EnrollmentsQueryFacade } from '../../facades/enrollments-query-facade';
import type { CreateEnrollmentInput as CreateEnrollmentDomainInput } from '../domain/create-enrollment-input';
import { Enrollment } from '../domain/enrollment';
import type { EnrollmentProps } from '../domain/enrollment-props';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentRepository } from '../repositories/enrollment-repository';
import { validateEnrollmentSelection } from './classroom-enrollment.service';
import { readEnrollmentResult, storeEnrollmentResult } from './enrollment-command.service';

export interface CreateEnrollmentInput extends CreateEnrollmentDomainInput {
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
}

export type CreateEnrollmentOutput = Omit<EnrollmentProps, 'lockRequest'>;

function toOutput({ lockRequest: _lockRequest, ...output }: EnrollmentProps): CreateEnrollmentOutput { return output; }

export class CreateEnrollmentService {
  constructor(
    private readonly repository: EnrollmentRepository,
    private readonly enrollmentsQueryFacade: EnrollmentsQueryFacade,
    private readonly peopleManagementFacade: Pick<PeopleManagementEnrollmentContract, 'validateMemberForEnrollment'>,
    private readonly academicCatalogFacade: Pick<AcademicCatalogClassroomEnrollmentContract, 'validateEnrollmentSelection'>,
  ) {}

  execute(input: CreateEnrollmentInput, transaction?: TransactionContext): Promise<CreateEnrollmentOutput> {
    const { actorId, correlationId, idempotencyKey, studentId, classroomGroupId, courseId, subjectIds, sortKey } = input;
    return this.repository.withTransaction(async (tx) => {
      await this.repository.lockCommandKey(idempotencyKey, tx);
      const processed = await this.repository.findProcessedCommand(idempotencyKey, tx);
      if (processed) {
        if (processed.commandType !== 'create') throw EnrollmentsDomainError.idempotencyKeyConflict();
        const { snapshot } = readEnrollmentResult(processed.replayResult);
        if (snapshot.studentId !== studentId || snapshot.classroomGroupId !== classroomGroupId || snapshot.sortKey !== sortKey) {
          throw EnrollmentsDomainError.idempotencyKeyConflict();
        }
        return toOutput(snapshot);
      }

      const enrollment = Enrollment.create(input);
      const member = await this.peopleManagementFacade.validateMemberForEnrollment({ memberId: studentId, requiredRole: 'STUDENT', correlationId });
      if (!member.exists) throw EnrollmentsDomainError.resourceNotFound('STUDENT', studentId);
      if (!member.isActive || !member.hasRequiredRole) throw EnrollmentsDomainError.studentNotEligible(studentId);

      const duplicate = await this.enrollmentsQueryFacade.checkDuplicateEnrollmentInTerm({ studentId, classroomGroupId, sortKey, correlationId }, tx);
      if (duplicate.hasDuplicate) throw EnrollmentsDomainError.duplicateEnrollmentInTerm(studentId, classroomGroupId, sortKey);
      const completedSubjectIds = await this.enrollmentsQueryFacade.getCompletedSubjectIdsForStudent(studentId, correlationId, tx);
      await validateEnrollmentSelection(this.academicCatalogFacade, {
        studentId, courseId, classroomGroupId, sortKey, subjectIds, completedSubjectIds, correlationId,
      });
      const snapshot = enrollment.toSnapshot();
      await this.repository.create(enrollment, {
        actorId, correlationId, idempotencyKey, commandType: 'create', primaryEvent: 'EnrollmentCreated',
        replayResult: storeEnrollmentResult({ snapshot }),
      }, tx);
      return toOutput(snapshot);
    }, transaction);
  }
}
