export { Member, normalizeFullName, FULL_NAME_MIN, FULL_NAME_MAX } from './member';
export type { MemberProps, CreateMemberInput, MemberContactProps, MemberDetailsChanges } from './member-props';
export { MemberStatus, MEMBER_STATUSES, isMemberStatus } from './member-status';
export { MemberAffiliationType, MEMBER_AFFILIATION_TYPES, isMemberAffiliationType } from './member-affiliation-type';
export { PeopleManagementDomainError, type ValidationViolation } from './people-management-domain-error';
export { MemberAccessPolicy, type ActorRole } from './member-access-policy';
export { isValidCpf, isValidCnpj, onlyDigits } from './documents';
export type { MemberDeps } from './member-deps';
