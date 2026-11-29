import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import type { Notifier } from '../notifications/notifier.js';
import type { Clock } from '../ports/clock.js';
import type { GroupInviteRepository } from '../ports/group-invite-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { Tx, UnitOfWork } from '../ports/unit-of-work.js';
import { saveGroup } from '../groups/shared.js';
import { inviteNotFound } from './errors.js';

interface Deps {
  uow: UnitOfWork;
  groups: GroupRepository;
  invites: GroupInviteRepository;
  notifier: Notifier;
  clock: Clock;
}

/** Only the invitee can see or answer an invite; anyone else gets 404. */
async function loadOwnInvite(deps: Deps, tx: Tx, actor: Actor, inviteId: string) {
  const invite = await deps.invites.findById(tx, inviteId);
  if (!invite || invite.inviteeId !== actor.userId) throw inviteNotFound();
  return invite;
}

export class AcceptInvite {
  constructor(private readonly deps: Deps) {}

  async execute(actor: Actor, inviteId: string): Promise<Group> {
    const { uow, groups, invites, clock } = this.deps;
    return uow.run(async (tx) => {
      const invite = await loadOwnInvite(this.deps, tx, actor, inviteId);
      const now = clock.now();
      invite.accept(now);
      const group = await groups.findById(tx, invite.groupId);
      if (!group) throw inviteNotFound();
      // They may have joined through a link meanwhile; accepting is still fine.
      if (!group.isMember(actor.userId)) {
        group.addMember(actor.userId, now);
        await saveGroup(groups, tx, group);
        await this.deps.notifier.notify(tx, {
          type: 'member_joined',
          actorId: actor.userId,
          group,
        });
      }
      await invites.save(tx, invite);
      return group;
    });
  }
}

export class DeclineInvite {
  constructor(private readonly deps: Deps) {}

  async execute(actor: Actor, inviteId: string): Promise<void> {
    await this.deps.uow.run(async (tx) => {
      const invite = await loadOwnInvite(this.deps, tx, actor, inviteId);
      invite.decline(this.deps.clock.now());
      await this.deps.invites.save(tx, invite);
    });
  }
}
