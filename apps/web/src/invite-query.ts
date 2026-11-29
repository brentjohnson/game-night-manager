import { normalizeUsername, USERNAME_PATTERN } from './username';

export type InviteQuery = { username: string } | { email: string };

/**
 * Turn what someone typed into the invite box into an exact-match lookup: an email if it
 * has an @ in the middle, otherwise a username (a leading @ is allowed, as in "@riley").
 */
export function parseInviteQuery(input: string): InviteQuery | { problem: string } {
  const value = input.trim();
  if (value.length === 0) return { problem: 'Enter a username or an email address.' };
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return { email: value.toLowerCase() };
  const username = normalizeUsername(value.replace(/^@/, ''));
  if (!USERNAME_PATTERN.test(username)) {
    return { problem: 'That is not a valid username or email address.' };
  }
  return { username };
}
