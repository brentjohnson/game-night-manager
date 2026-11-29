import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import type { Notifier } from '../notifications/notifier.js';
import type { Clock } from '../ports/clock.js';
import type { GroupInviteRepository } from '../ports/group-invite-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { JoinLinkRepository } from '../ports/join-link-repository.js';
import type { SecretTokens } from '../ports/secret-tokens.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { saveGroup } from '../groups/shared.js';
import { hashSecret, joinLinkNotFound } from './shared.js';

export class JoinGroup {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      joinLinks: JoinLinkRepository;
      invites: GroupInviteRepository;
      tokens: SecretTokens;
      notifier: Notifier;
      clock: Clock;
    },
  ) {}

  async execute(actor: Actor, secret: string): Promise<Group> {
    const { uow, groups, joinLinks, invites, tokens, clock } = this.deps;
    return uow.run(async (tx) => {
      // Lock the link first so concurrent joins are counted one at a time.
      const link = await joinLinks.findBySecretHash(tx, hashSecret(tokens, secret), {
        forUpdate: true,
      });
      const group = link ? await groups.findById(tx, link.groupId) : null;
      if (!link || !group) throw joinLinkNotFound();
      if (group.isMember(actor.userId)) return group; // Idempotent; doesn't use up the link.

      const now = clock.now();
      link.recordUse(now);
      group.addMember(actor.userId, now);
      await saveGroup(groups, tx, group);
      await joinLinks.save(tx, link);
      await this.deps.notifier.notify(tx, {
        type: 'member_joined',
        actorId: actor.userId,
        group,
      });

      // A pending direct invite to the same group is now answered.
      const invite = await invites.findPending(tx, group.id, actor.userId);
      if (invite) {
        invite.accept(now);
        await invites.save(tx, invite);
      }
      return group;
    });
  }
}
