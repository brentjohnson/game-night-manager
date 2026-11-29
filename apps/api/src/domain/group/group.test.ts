import { describe, expect, it } from 'vitest';
import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import { Group } from './group.js';

const now = new Date('2026-11-28T20:00:00Z');
const later = new Date('2026-11-29T20:00:00Z');

const newGroup = () =>
  Group.create({ id: 'g1', name: '  Friday Crew ', description: '  ', ownerId: 'riley', now });

const codeOf = (fn: () => void) => {
  try {
    fn();
  } catch (err) {
    return (err as DomainRuleError).code;
  }
  throw new Error('expected an error');
};

describe('Group.create', () => {
  it('makes the creator the only member and owner', () => {
    const group = newGroup();
    expect(group.name).toBe('Friday Crew');
    expect(group.description).toBeNull();
    expect(group.ownerId).toBe('riley');
    expect(group.memberCount).toBe(1);
    expect(group.roleOf('riley')).toBe('owner');
  });

  it.each(['', '   ', 'x'.repeat(61)])('rejects the name %j', (name) => {
    expect(() => Group.create({ id: 'g', name, ownerId: 'u', now })).toThrow(DomainValidationError);
  });

  it('rejects an overlong description', () => {
    expect(() =>
      Group.create({ id: 'g', name: 'ok', description: 'x'.repeat(501), ownerId: 'u', now }),
    ).toThrow(DomainValidationError);
  });
});

describe('membership', () => {
  it('adds members once', () => {
    const group = newGroup();
    group.addMember('sam', later);
    expect(group.roleOf('sam')).toBe('member');
    expect(group.updatedAt).toEqual(later);
    expect(codeOf(() => group.addMember('sam', later))).toBe('ALREADY_MEMBER');
  });

  it('sorts members owner, admins, members', () => {
    const group = newGroup();
    group.addMember('sam', now);
    group.addMember('priya', now);
    group.changeRole('priya', 'admin', now);
    expect(group.members.map((m) => m.userId)).toEqual(['riley', 'priya', 'sam']);
  });

  it("never changes the owner's role directly", () => {
    const group = newGroup();
    expect(codeOf(() => group.changeRole('riley', 'member', now))).toBe('OWNER_ROLE_FIXED');
  });

  it('lets members leave but not the owner (BR-7)', () => {
    const group = newGroup();
    group.addMember('sam', now);
    group.removeMember('sam', later);
    expect(group.isMember('sam')).toBe(false);
    expect(codeOf(() => group.removeMember('riley', later))).toBe('OWNER_CANNOT_LEAVE');
  });
});

describe('Group.transferOwnership', () => {
  it('swaps owner and keeps the previous owner as admin', () => {
    const group = newGroup();
    group.addMember('sam', now);
    group.transferOwnership('sam', later);
    expect(group.ownerId).toBe('sam');
    expect(group.roleOf('riley')).toBe('admin');
    expect(group.members.filter((m) => m.role === 'owner')).toHaveLength(1);
  });

  it('rejects transferring to the current owner', () => {
    expect(codeOf(() => newGroup().transferOwnership('riley', now))).toBe('ALREADY_OWNER');
  });

  it('requires the new owner to be a member', () => {
    expect(codeOf(() => newGroup().transferOwnership('stranger', now))).toBe('MEMBER_NOT_FOUND');
  });
});

describe('Group.edit and archive', () => {
  it('edits name and clears the description with null', () => {
    const group = Group.create({ id: 'g', name: 'A', description: 'B', ownerId: 'u', now });
    group.edit({ name: 'C', description: null }, later);
    expect(group.name).toBe('C');
    expect(group.description).toBeNull();
  });

  it('archives once', () => {
    const group = newGroup();
    group.archive(now);
    group.archive(later);
    expect(group.archivedAt).toEqual(now);
  });
});
