import { DomainValidationError } from './errors.js';

export const DEFAULT_TIME_ZONE = 'UTC';

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function parseTimeZone(value: string): string {
  const trimmed = value.trim();
  if (!isValidTimeZone(trimmed)) {
    throw new DomainValidationError(
      'INVALID_TIME_ZONE',
      `"${value}" is not a known IANA time zone.`,
      'timeZone',
    );
  }
  return trimmed;
}
