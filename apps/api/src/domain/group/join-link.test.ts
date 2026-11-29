import { describe, expect, it } from 'vitest';
import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import { JoinLink } from './join-link.js';

const now = new Date('2026-11-28T20:00:00Z');
const hour = 3_600_000;
const at = (ms: number) => new Date(now.getTime() + ms);

const newLink = (opts: { expiresAt?: Date | null; maxUses?: number | null } = {}) =>
  JoinLink.create({
    id: 'l1',
    groupId: 'g1',
    tokenHash: 't',
    codeHash: 'c',
    createdById: 'riley',
    now,
    ...opts,
  });

const codeOf = (fn: () => void) => {
  try {
    fn();
  } catch (err) {
    return (err as DomainRuleError).code;
  }
  throw new Error('expected an error');
};

describe('JoinLink.create', () => {
  it('rejects an expiry that is not in the future', () => {
    expect(() => newLink({ expiresAt: now })).toThrow(DomainValidationError);
  });

  it.each([0, -1, 1.5, 1001])('rejects maxUses %j', (maxUses) => {
    expect(() => newLink({ maxUses })).toThrow(DomainValidationError);
  });
});

describe('JoinLink validity (BR-8)', () => {
  it('is active until it expires', () => {
    const link = newLink({ expiresAt: at(hour) });
    expect(link.statusAt(now)).toBe('active');
    expect(link.statusAt(at(hour))).toBe('expired');
    expect(codeOf(() => link.recordUse(at(hour)))).toBe('JOIN_LINK_EXPIRED');
  });

  it('is exhausted after maxUses', () => {
    const link = newLink({ maxUses: 2 });
    link.recordUse(now);
    link.recordUse(now);
    expect(link.useCount).toBe(2);
    expect(link.statusAt(now)).toBe('exhausted');
    expect(codeOf(() => link.recordUse(now))).toBe('JOIN_LINK_EXHAUSTED');
  });

  it('reports revoked ahead of other states, and revoking is idempotent', () => {
    const link = newLink({ expiresAt: at(hour), maxUses: 1 });
    link.recordUse(now);
    link.revoke(now);
    link.revoke(at(hour));
    expect(link.revokedAt).toEqual(now);
    expect(link.statusAt(at(2 * hour))).toBe('revoked');
    expect(codeOf(() => link.assertUsable(now))).toBe('JOIN_LINK_REVOKED');
  });

  it('never expires or runs out without limits', () => {
    const link = newLink();
    for (let i = 0; i < 50; i++) link.recordUse(at(i * 1000 * hour));
    expect(link.statusAt(at(10_000 * hour))).toBe('active');
  });
});
