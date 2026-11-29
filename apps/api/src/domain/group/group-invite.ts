import { DomainRuleError } from '../shared/errors.js';
import type { UserId } from '../user/user.js';
import type { GroupId } from './group.js';

export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'revoked';

export interface GroupInviteProps {
  id: string;
  groupId: GroupId;
  inviteeId: UserId;
  invitedById: UserId;
  status: InviteStatus;
  createdAt: Date;
  respondedAt: Date | null;
}

/** A direct invite from a group's owner or admin to one user. Only pending invites change. */
export class GroupInvite {
  private constructor(private props: GroupInviteProps) {}

  static create(input: {
    id: string;
    groupId: GroupId;
    inviteeId: UserId;
    invitedById: UserId;
    now: Date;
  }): GroupInvite {
    return new GroupInvite({
      id: input.id,
      groupId: input.groupId,
      inviteeId: input.inviteeId,
      invitedById: input.invitedById,
      status: 'pending',
      createdAt: input.now,
      respondedAt: null,
    });
  }

  static rehydrate(props: GroupInviteProps): GroupInvite {
    return new GroupInvite({ ...props });
  }

  get id(): string {
    return this.props.id;
  }
  get groupId(): GroupId {
    return this.props.groupId;
  }
  get inviteeId(): UserId {
    return this.props.inviteeId;
  }
  get invitedById(): UserId {
    return this.props.invitedById;
  }
  get status(): InviteStatus {
    return this.props.status;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }

  accept(now: Date): void {
    this.settle('accepted', now);
  }

  decline(now: Date): void {
    this.settle('declined', now);
  }

  revoke(now: Date): void {
    this.settle('revoked', now);
  }

  toProps(): Readonly<GroupInviteProps> {
    return { ...this.props };
  }

  private settle(status: Exclude<InviteStatus, 'pending'>, now: Date): void {
    if (this.props.status !== 'pending') {
      throw new DomainRuleError(
        'INVITE_NOT_PENDING',
        `This invite was already ${this.props.status}.`,
      );
    }
    this.props.status = status;
    this.props.respondedAt = now;
  }
}
