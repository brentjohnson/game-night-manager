import { describe, expect, it } from 'vitest';
import { normalizeUsername, usernameProblem } from './username';

describe('username rules', () => {
  it('lowercases and trims', () => {
    expect(normalizeUsername('  Riley_42 ')).toBe('riley_42');
  });

  it.each([
    ['', 'Pick a username.'],
    ['ab', 'At least 3 characters.'],
    ['a'.repeat(21), 'At most 20 characters.'],
    ['has-dash', 'Use only letters, digits and underscores.'],
  ])('flags %j', (input, message) => {
    expect(usernameProblem(input)).toBe(message);
  });

  it('accepts valid names', () => {
    expect(usernameProblem('Riley')).toBeNull();
  });
});
