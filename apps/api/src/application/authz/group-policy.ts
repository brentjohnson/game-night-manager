import type { Group, GroupRole } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { ForbiddenError, NotFoundError } from '../errors.js';

/**
 * Authorization for group actions: the role table in feature doc §4.4.2.
 *
 * Non-members get 404 so the API never reveals that a group exists (architecture §4.2);
 * members whose role is too low get 403.
 */

export const groupNotFound = () =>
  new NotFoundError('GROUP_NOT_FOUND', 'Group not found, or you are not a member.');

export const memberNotFound = () =>
  new NotFoundError('MEMBER_NOT_FOUND', 'That user is not in this group.');

const insufficientRole = (action: string) =>
  new ForbiddenError(
    'INSUFFICIENT_GROUP_ROLE',
    `Your role in this group does not allow you to ${action}.`,
  );

/** Load-and-check helper: the group must exist and the actor must belong to it. */
export function requireGroupMember(group: Group | null, actor: Actor): asserts group is Group {
  if (!group || !group.isMember(actor.userId)) throw groupNotFound();
}

function requireRole(group: Group, actor: Actor, roles: GroupRole[], action: string): void {
  requireGroupMember(group, actor);
  if (!roles.includes(group.roleOf(actor.userId)!)) throw insufficientRole(action);
}

export const assertCanEditGroup = (group: Group, actor: Actor) =>
  requireRole(group, actor, ['owner', 'admin'], 'edit it');

export const assertCanManageInvites = (group: Group, actor: Actor) =>
  requireRole(group, actor, ['owner', 'admin'], 'invite people or manage join links');

export const assertCanChangeRoles = (group: Group, actor: Actor) =>
  requireRole(group, actor, ['owner'], 'promote or demote admins');

export const assertIsOwner = (group: Group, actor: Actor) =>
  requireRole(group, actor, ['owner'], 'transfer ownership or delete it');

/**
 * Removing someone else: the owner may remove anyone; admins may remove plain members only.
 * Leaving (target is the actor) is always allowed here; the aggregate stops the owner (BR-7).
 */
export function assertCanRemoveMember(group: Group, actor: Actor, targetUserId: string): void {
  requireGroupMember(group, actor);
  if (targetUserId === actor.userId) return;
  const targetRole = group.roleOf(targetUserId);
  if (!targetRole) throw memberNotFound();
  const actorRole = group.roleOf(actor.userId)!;
  const allowed = actorRole === 'owner' || (actorRole === 'admin' && targetRole === 'member');
  if (!allowed) throw insufficientRole('remove that member');
}
