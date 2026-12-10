import type { ClassroomGroupProps, ClassroomGroupStatus } from '../domain/classroom-group';
import type { ClassroomGroupRepository } from '../repositories/classroom-group-repository';

export interface ListClassroomGroupsServiceInput {
  page: number;
  limit: number;
  courseId?: string;
  academicTerm?: string;
  status?: ClassroomGroupStatus;
  correlationId: string;
}

export interface ListClassroomGroupsOutput {
  items: ClassroomGroupProps[];
  page: number;
  limit: number;
  total: number;
}

export interface ListClassroomGroupsUseCase {
  execute(input: ListClassroomGroupsServiceInput): Promise<ListClassroomGroupsOutput>;
}

export class ListClassroomGroupsService implements ListClassroomGroupsUseCase {
  constructor(private readonly classroomGroupRepository: ClassroomGroupRepository) {}

  async execute(input: ListClassroomGroupsServiceInput): Promise<ListClassroomGroupsOutput> {
    const normalizedTerm = input.academicTerm?.trim();
    const { items, total } = await this.classroomGroupRepository.findPage({
      page: input.page,
      limit: input.limit,
      ...(input.courseId && { courseId: input.courseId }),
      ...(normalizedTerm && { academicTerm: normalizedTerm }),
      ...(input.status && { status: input.status }),
    });

    return {
      items: items.map((group) => group.toSnapshot()),
      page: input.page,
      limit: input.limit,
      total,
    };
  }
}