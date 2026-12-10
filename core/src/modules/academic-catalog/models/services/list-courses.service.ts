import type { CourseProps, CourseStatus } from '../domain/course';
import type { CourseRepository } from '../repositories/course-repository';

export interface ListCoursesServiceInput {
  page: number;
  limit: number;
  status?: CourseStatus;
  search?: string;
  correlationId: string;
}

export type ListedCourse = CourseProps & { totalWorkloadHours: number };

export interface ListCoursesOutput {
  items: ListedCourse[];
  page: number;
  limit: number;
  total: number;
}

export interface ListCoursesUseCase {
  execute(input: ListCoursesServiceInput): Promise<ListCoursesOutput>;
}

export class ListCoursesService implements ListCoursesUseCase {
  constructor(private readonly courseRepository: CourseRepository) {}

  async execute(input: ListCoursesServiceInput): Promise<ListCoursesOutput> {
    const search = input.search?.trim().toLowerCase();
    const { items, total } = await this.courseRepository.findPage({
      page: input.page,
      limit: input.limit,
      ...(input.status && { status: input.status }),
      ...(search && { search }),
    });

    const mapped: ListedCourse[] = items.map((course) => ({
      ...course.toSnapshot(),
      totalWorkloadHours: course.totalWorkloadHours,
    }));

    return {
      items: mapped,
      page: input.page,
      limit: input.limit,
      total,
    };
  }
}