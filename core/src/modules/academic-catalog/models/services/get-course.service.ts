import { AcademicCatalogDomainError } from '../domain/academic-catalog-domain-error';
import type { CourseProps } from '../domain/course';
import type { CourseRepository } from '../repositories/course-repository';

export interface GetCourseServiceInput {
  courseId: string;
  correlationId: string;
}

export type GetCourseOutput = CourseProps & { totalWorkloadHours: number };

export interface GetCourseUseCase {
  execute(input: GetCourseServiceInput): Promise<GetCourseOutput>;
}

export class GetCourseService implements GetCourseUseCase {
  constructor(private readonly courseRepository: CourseRepository) {}

  async execute(input: GetCourseServiceInput): Promise<GetCourseOutput> {
    const course = await this.courseRepository.findById(input.courseId);
    if (!course) {
      throw AcademicCatalogDomainError.courseNotFound(input.courseId);
    }

    return {
      ...course.toSnapshot(),
      totalWorkloadHours: course.totalWorkloadHours,
    };
  }
}