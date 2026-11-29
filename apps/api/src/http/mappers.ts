import type { Group } from '../domain/group/group.js';
import type { User } from '../domain/user/user.js';
import type {
  InviteView,
  JoinLinkView,
  MemberView,
  MyInviteView,
} from '../application/groups/views.js';
import type { Schemas } from './openapi-types.js';

const iso = (d: Date) => d.toISOString();
const isoOrNull = (d: Date | null) => (d ? d.toISOString() : null);

export function toUserDto(user: User): Schemas['User'] {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    timeZone: user.timeZone,
    bggUsername: user.bggUsername,
    needsOnboarding: user.needsOnboarding,
    createdAt: iso(user.createdAt),
  };
}

/** What other people may see of a user: never the email. */
export function toPublicUserDto(user: User): Schemas['PublicUser'] {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
  };
}

/** A group as seen by one of its members. */
export function toGroupDto(group: Group, viewerId: string): Schemas['Group'] {
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    myRole: group.roleOf(viewerId) ?? 'member',
    memberCount: group.memberCount,
    createdAt: iso(group.createdAt),
    updatedAt: iso(group.updatedAt),
  };
}

export function toGroupSummaryDto(group: Group): Schemas['GroupSummary'] {
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    memberCount: group.memberCount,
  };
}

/** Strong ETag from the group's version. */
export const groupEtag = (group: Group) => `"${group.version}"`;

/**
 * The version an If-Match header asks for. `*` or no header means "any version". A value
 * that isn't one of our ETags can never match, so it maps to -1 (and a 412).
 */
export function expectedVersionFrom(ifMatch: string | undefined): number | undefined {
  if (ifMatch === undefined) return undefined;
  const tags = ifMatch.split(',').map((t) => t.trim());
  if (tags.includes('*')) return undefined;
  const match = tags.map((t) => /^"(\d+)"$/.exec(t)).find(Boolean);
  return match ? Number(match[1]) : -1;
}

export function toMemberDto({ membership, user }: MemberView): Schemas['GroupMember'] {
  return { user: toPublicUserDto(user), role: membership.role, joinedAt: iso(membership.joinedAt) };
}

export function toGroupInviteDto({
  invite,
  invitee,
  invitedBy,
}: InviteView): Schemas['GroupInvite'] {
  return {
    id: invite.id,
    groupId: invite.groupId,
    invitee: toPublicUserDto(invitee),
    invitedBy: toPublicUserDto(invitedBy),
    status: invite.status,
    createdAt: iso(invite.createdAt),
  };
}

export function toMyGroupInviteDto({
  invite,
  group,
  invitedBy,
}: MyInviteView): Schemas['MyGroupInvite'] {
  return {
    id: invite.id,
    group: toGroupSummaryDto(group),
    invitedBy: toPublicUserDto(invitedBy),
    createdAt: iso(invite.createdAt),
  };
}

export function toJoinLinkDto({ link, status, createdBy }: JoinLinkView): Schemas['JoinLink'] {
  return {
    id: link.id,
    groupId: link.groupId,
    status,
    expiresAt: isoOrNull(link.expiresAt),
    maxUses: link.maxUses,
    useCount: link.useCount,
    createdBy: toPublicUserDto(createdBy),
    createdAt: iso(link.createdAt),
    revokedAt: isoOrNull(link.revokedAt),
  };
}
