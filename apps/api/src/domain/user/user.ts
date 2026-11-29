import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import { DEFAULT_TIME_ZONE, parseTimeZone } from '../shared/time-zone.js';

export type UserId = string;

/** Must match `Username.yaml` in the API spec. */
export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
/** Must match `BggUsername.yaml` in the API spec. */
export const BGG_USERNAME_PATTERN = /^[A-Za-z0-9_]{1,50}$/;
export const DISPLAY_NAME_MAX = 50;

export interface UserProps {
  id: UserId;
  username: string | null;
  displayName: string;
  email: string | null;
  emailVerified: boolean;
  avatarUrl: string | null;
  timeZone: string;
  bggUsername: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProvisionUserInput {
  id: UserId;
  displayName: string | null;
  email: string | null;
  emailVerified: boolean;
  avatarUrl: string | null;
  now: Date;
}

export function parseUsername(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!USERNAME_PATTERN.test(normalized)) {
    throw new DomainValidationError(
      'INVALID_USERNAME',
      'Usernames are 3–20 characters: lowercase letters, digits and underscores.',
      'username',
    );
  }
  return normalized;
}

function parseDisplayName(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > DISPLAY_NAME_MAX) {
    throw new DomainValidationError(
      'INVALID_DISPLAY_NAME',
      `Display names are 1–${DISPLAY_NAME_MAX} characters.`,
      'displayName',
    );
  }
  return trimmed;
}

function parseBggUsername(value: string): string {
  const trimmed = value.trim();
  if (!BGG_USERNAME_PATTERN.test(trimmed)) {
    throw new DomainValidationError(
      'INVALID_BGG_USERNAME',
      'That does not look like a BoardGameGeek username.',
      'bggUsername',
    );
  }
  return trimmed;
}

/** Best-effort display name from identity-provider claims. */
function fallbackDisplayName(name: string | null, email: string | null): string {
  const candidate = name?.trim() || email?.split('@')[0]?.trim() || 'Player';
  return candidate.slice(0, DISPLAY_NAME_MAX);
}

/**
 * The User aggregate. Holds profile data only; authentication lives with the identity
 * provider and is linked through identities (see UserRepository).
 */
export class User {
  private constructor(private props: UserProps) {}

  /** First sign-in: create a user from identity-provider claims. */
  static provision(input: ProvisionUserInput): User {
    return new User({
      id: input.id,
      username: null,
      displayName: fallbackDisplayName(input.displayName, input.email),
      // Only keep emails the provider has verified; they are used for exact-match invites.
      email: input.emailVerified && input.email ? input.email.trim().toLowerCase() : null,
      emailVerified: input.emailVerified && !!input.email,
      avatarUrl: input.avatarUrl,
      timeZone: DEFAULT_TIME_ZONE,
      bggUsername: null,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  /** Rebuild from persistence. No validation: stored data is trusted. */
  static rehydrate(props: UserProps): User {
    return new User({ ...props });
  }

  get id(): UserId {
    return this.props.id;
  }
  get username(): string | null {
    return this.props.username;
  }
  get displayName(): string {
    return this.props.displayName;
  }
  get email(): string | null {
    return this.props.email;
  }
  get avatarUrl(): string | null {
    return this.props.avatarUrl;
  }
  get timeZone(): string {
    return this.props.timeZone;
  }
  get bggUsername(): string | null {
    return this.props.bggUsername;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get needsOnboarding(): boolean {
    return this.props.username === null;
  }

  /** The username is chosen once, during onboarding. */
  chooseUsername(value: string, now: Date): void {
    const username = parseUsername(value);
    if (this.props.username !== null) {
      if (this.props.username === username) return;
      throw new DomainRuleError('USERNAME_ALREADY_SET', 'Your username has already been set.');
    }
    this.props.username = username;
    this.touch(now);
  }

  rename(value: string, now: Date): void {
    this.props.displayName = parseDisplayName(value);
    this.touch(now);
  }

  changeTimeZone(value: string, now: Date): void {
    this.props.timeZone = parseTimeZone(value);
    this.touch(now);
  }

  /** Link or (with null) unlink a BoardGameGeek account. Import triggering arrives in Phase 2. */
  setBggUsername(value: string | null, now: Date): void {
    this.props.bggUsername = value === null ? null : parseBggUsername(value);
    this.touch(now);
  }

  toProps(): Readonly<UserProps> {
    return { ...this.props };
  }

  private touch(now: Date): void {
    this.props.updatedAt = now;
  }
}
