import type { AcademicCatalogContract as AcademicCatalogOperationsContract } from './academic-catalog-operations-contract';

export type {
  GetAttendanceMinimumThresholdInput,
  AttendanceMinimumThresholdOutput as GetAttendanceMinimumThresholdOutput,
  ValidateTeacherScopeInput,
  ValidateTeacherScopeOutput,
} from './academic-catalog-operations-contract';

export type AcademicCatalogContract = Pick<
  AcademicCatalogOperationsContract,
  'getAttendanceMinimumThreshold' | 'validateTeacherScope'
>;
