import { GroupInvite } from '../../domain/group/group-invite.js';
import type { Actor } from '../auth.js';
import { assertCanManageInvites, requireGroupMember } from '../authz/group-policy.js';
import { ConflictError, NotFoundError } from '../errors.js';
import type { Notifier } from '../notifications/notifier.js';
import type { Clock } from '../ports/clock.js';
import {
  InviteAlreadyPendingError,
  type GroupInviteRepository,
} from '../ports/group-invite-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import type { InviteView } from '../groups/views.js';

const alreadyPending = () =>
  new ConflictError('INVITE_ALREADY_PENDING', 'That user already has a pending invite.');

export class CreateInvite {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      invites: GroupInviteRepository;
      users: UserRepository;
      notifier: Notifier;
      clock: Clock;
      ids: IdGenerator;
    },
  ) {}

  async execute(actor: Actor, cmd: { groupId: string; userId: string }): Promise<InviteView> {
    const { uow, groups, invites, users, clock, ids } = this.deps;
    try {
      return await uow.run(async (tx) => {
        const group = await groups.findById(tx, cmd.groupId);
        requireGroupMember(group, actor);
        assertCanManageInvites(group, actor);

        const invitee = await users.findById(tx, cmd.userId);
        if (!invitee) throw new NotFoundError('USER_NOT_FOUND', 'No user with that ID.');
        if (group.isMember(invitee.id)) {
          throw new ConflictError('ALREADY_MEMBER', 'That user is already in this group.');
        }
        if (await invites.findPending(tx, group.id, invitee.id)) throw alreadyPending();

        const invite = GroupInvite.create({
          id: ids.newId(),
          groupId: group.id,
          inviteeId: invitee.id,
          invitedById: actor.userId,
          now: clock.now(),
        });
        await invites.create(tx, invite);
        await this.deps.notifier.notify(tx, {
          type: 'group_invite',
          actorId: actor.userId,
          group,
          inviteeId: invitee.id,
        });
        const invitedBy = (await users.findById(tx, actor.userId))!;
        return { invite, invitee, invitedBy };
      });
    } catch (err) {
      // The pre-check can lose a race; the partial unique index is the real guarantee.
      if (err instanceof InviteAlreadyPendingError) throw alreadyPending();
      throw err;
    }
  }
}
