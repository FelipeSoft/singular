export class InvalidCredentialsError extends Error {
  readonly statusCode = 401;
  readonly code = 'INVALID_CREDENTIALS';
  constructor() { super('The provided credentials are invalid.'); this.name = 'InvalidCredentialsError'; }
}
export class ForbiddenOperationError extends Error {
  readonly statusCode = 403;
  readonly code = 'FORBIDDEN';
  constructor(message = 'You do not have permission to perform this operation.') { super(message); this.name = 'ForbiddenOperationError'; }
}
export class PeopleManagementUnavailableError extends Error {
  readonly statusCode = 503;
  readonly code = 'PEOPLE_MANAGEMENT_UNAVAILABLE';
  constructor() { super('People Management is temporarily unavailable.'); this.name = 'PeopleManagementUnavailableError'; }
}
export class InvalidCurrentPasswordError extends Error {
  readonly statusCode = 401;
  readonly code = 'INVALID_CREDENTIALS';
  constructor() { super('Current password is incorrect or session is invalid.'); this.name = 'InvalidCurrentPasswordError'; }
}
