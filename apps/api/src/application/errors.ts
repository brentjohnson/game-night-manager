/**
 * Errors raised by use cases. The HTTP layer maps each class to a status code
 * and an RFC 9457 Problem Details body (see http/problem.ts).
 */
export abstract class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Missing or invalid access token.') {
    super('UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {}

export class NotFoundError extends AppError {}

export class ConflictError extends AppError {}

/** The request is well-formed per the spec but its values are unusable (a bad cursor...). */
export class BadRequestError extends AppError {}

/** An `If-Match` precondition did not hold. */
export class PreconditionFailedError extends AppError {
  constructor(message = 'This resource has changed since you loaded it. Reload and try again.') {
    super('PRECONDITION_FAILED', message);
  }
}
