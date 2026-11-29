import type { GroupInvite } from '../../domain/group/group-invite.js';
import type { Tx } from './unit-of-work.js';

/** Thrown by `create` when the user already has a pending invite to the group. */
export class InviteAlreadyPendingError extends Error {}

export interface GroupInviteRepository {
  findById(tx: Tx, id: string): Promise<GroupInvite | null>;
  findPending(tx: Tx, groupId: string, inviteeId: string): Promise<GroupInvite | null>;
  /** Newest first. */
  listPendingForGroup(tx: Tx, groupId: string): Promise<GroupInvite[]>;
  /** Newest first. */
  listPendingForInvitee(tx: Tx, inviteeId: string): Promise<GroupInvite[]>;
  create(tx: Tx, invite: GroupInvite): Promise<void>;
  save(tx: Tx, invite: GroupInvite): Promise<void>;
}
