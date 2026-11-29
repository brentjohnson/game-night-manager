import { describe, expect, it } from 'vitest';
import { DomainRuleError } from '../shared/errors.js';
import { GroupInvite } from './group-invite.js';

const now = new Date('2026-11-28T20:00:00Z');
const newInvite = () =>
  GroupInvite.create({ id: 'i1', groupId: 'g1', inviteeId: 'sam', invitedById: 'riley', now });

describe('GroupInvite', () => {
  it('starts pending and settles once', () => {
    const invite = newInvite();
    expect(invite.status).toBe('pending');
    invite.accept(now);
    expect(invite.status).toBe('accepted');
    expect(() => invite.decline(now)).toThrow(DomainRuleError);
  });

  it.each(['decline', 'revoke'] as const)('can be %sd while pending', (action) => {
    const invite = newInvite();
    invite[action](now);
    expect(invite.toProps().respondedAt).toEqual(now);
  });
});
