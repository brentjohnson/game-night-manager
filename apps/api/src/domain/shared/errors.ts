/**
 * Errors raised by domain objects when a business rule is broken.
 * They carry a stable, machine-readable `code` that the HTTP layer exposes to clients.
 */
export abstract class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** A value is malformed (bad username, unknown time zone...). Maps to 400. */
export class DomainValidationError extends DomainError {
  constructor(
    code: string,
    message: string,
    readonly field?: string,
  ) {
    super(code, message);
  }
}

/** A valid request is not allowed in the current state (username already set...). Maps to 409. */
export class DomainRuleError extends DomainError {}
