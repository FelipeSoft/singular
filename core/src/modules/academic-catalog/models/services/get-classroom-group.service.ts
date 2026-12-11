import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { ClassroomGroupProps } from '../domain/classroom-group';
import type { ClassroomGroupRepository } from '../repositories/classroom-group-repository';

export interface GetClassroomGroupServiceInput {
  classroomGroupId: string;
  correlationId: string;
}

export interface GetClassroomGroupOutput {
  classroomGroup: ClassroomGroupProps;
}

export interface GetClassroomGroupUseCase {
  execute(input: GetClassroomGroupServiceInput): Promise<GetClassroomGroupOutput>;
}

export class GetClassroomGroupService implements GetClassroomGroupUseCase {
  constructor(private readonly classroomGroupRepository: ClassroomGroupRepository) {}

  async execute(input: GetClassroomGroupServiceInput): Promise<GetClassroomGroupOutput> {
    const group = await this.classroomGroupRepository.findById(input.classroomGroupId);
    if (!group) {
      throw AcademicCatalogDomainError.classroomNotFound(input.classroomGroupId);
    }

    return {
      classroomGroup: group.toSnapshot(),
    };
  }
}