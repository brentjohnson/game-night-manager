import { describe, expect, it } from 'vitest';
import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import { User } from './user.js';

const now = new Date('2026-11-28T20:00:00Z');

function newUser(overrides: Partial<Parameters<typeof User.provision>[0]> = {}) {
  return User.provision({
    id: '01937d3a-5b7c-7e3f-9a51-2f8c6d4e1b20',
    displayName: 'Riley Chen',
    email: 'Riley@Example.com',
    emailVerified: true,
    avatarUrl: null,
    now,
    ...overrides,
  });
}

describe('User.provision', () => {
  it('starts without a username, so onboarding is needed', () => {
    const user = newUser();
    expect(user.username).toBeNull();
    expect(user.needsOnboarding).toBe(true);
    expect(user.timeZone).toBe('UTC');
  });

  it('keeps a verified email, lowercased', () => {
    expect(newUser().email).toBe('riley@example.com');
  });

  it('drops an unverified email', () => {
    expect(newUser({ emailVerified: false }).email).toBeNull();
  });

  it('falls back to the email local part, then "Player", for the display name', () => {
    expect(newUser({ displayName: null }).displayName).toBe('Riley');
    expect(newUser({ displayName: '  ', email: null }).displayName).toBe('Player');
  });
});

describe('User.chooseUsername', () => {
  it('normalizes to lowercase and completes onboarding', () => {
    const user = newUser();
    user.chooseUsername('  Riley_42 ', now);
    expect(user.username).toBe('riley_42');
    expect(user.needsOnboarding).toBe(false);
  });

  it.each(['ab', 'has space', 'way_too_long_for_a_username', 'dash-name'])('rejects %j', (bad) => {
    expect(() => newUser().chooseUsername(bad, now)).toThrow(DomainValidationError);
  });

  it('can only be set once', () => {
    const user = newUser();
    user.chooseUsername('riley', now);
    expect(() => user.chooseUsername('someone_else', now)).toThrow(DomainRuleError);
  });

  it('treats re-sending the same username as a no-op', () => {
    const user = newUser();
    user.chooseUsername('riley', now);
    expect(() => user.chooseUsername('riley', now)).not.toThrow();
  });
});

describe('profile updates', () => {
  it('accepts IANA time zones and rejects unknown ones', () => {
    const user = newUser();
    user.changeTimeZone('America/Chicago', now);
    expect(user.timeZone).toBe('America/Chicago');
    expect(() => user.changeTimeZone('Mars/Olympus_Mons', now)).toThrow(DomainValidationError);
  });

  it('links and unlinks a BGG username', () => {
    const user = newUser();
    user.setBggUsername('riley_plays', now);
    expect(user.bggUsername).toBe('riley_plays');
    user.setBggUsername(null, now);
    expect(user.bggUsername).toBeNull();
  });

  it('rejects blank display names', () => {
    expect(() => newUser().rename('   ', now)).toThrow(DomainValidationError);
  });
});
