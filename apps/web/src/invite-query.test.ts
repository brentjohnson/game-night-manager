import { describe, expect, it } from 'vitest';
import { parseInviteQuery } from './invite-query';

describe('parseInviteQuery', () => {
  it.each([
    ['riley', { username: 'riley' }],
    ['@Riley_42 ', { username: 'riley_42' }],
    ['Riley@Example.com', { email: 'riley@example.com' }],
  ])('reads %j', (input, expected) => {
    expect(parseInviteQuery(input)).toEqual(expected);
  });

  it.each(['', '   ', 'ab', 'not a name', '@', 'riley@'])('rejects %j', (input) => {
    expect(parseInviteQuery(input)).toHaveProperty('problem');
  });
});
