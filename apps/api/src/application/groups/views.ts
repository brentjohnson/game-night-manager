import type { Group, Membership } from '../../domain/group/group.js';
import type { GroupInvite } from '../../domain/group/group-invite.js';
import type { JoinLink, JoinLinkStatus } from '../../domain/group/join-link.js';
import type { User } from '../../domain/user/user.js';

/** Read models returned by group use cases. The HTTP layer maps them to DTOs. */
export interface MemberView {
  membership: Readonly<Membership>;
  user: User;
}

export interface InviteView {
  invite: GroupInvite;
  invitee: User;
  invitedBy: User;
}

export interface MyInviteView {
  invite: GroupInvite;
  group: Group;
  invitedBy: User;
}

export interface JoinLinkView {
  link: JoinLink;
  status: JoinLinkStatus;
  createdBy: User;
}

export interface CreatedJoinLinkView extends JoinLinkView {
  token: string;
  code: string;
}

export interface JoinPreviewView {
  group: Group;
  alreadyMember: boolean;
}
