import type { Actor } from '../auth.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { JoinLinkRepository } from '../ports/join-link-repository.js';
import type { SecretTokens } from '../ports/secret-tokens.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { JoinPreviewView } from '../groups/views.js';
import { hashSecret, joinLinkNotFound } from './shared.js';

/** Shows a signed-in user which group a link leads to, before they confirm joining. */
export class PreviewJoinLink {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      joinLinks: JoinLinkRepository;
      tokens: SecretTokens;
      clock: Clock;
    },
  ) {}

  async execute(actor: Actor, secret: string): Promise<JoinPreviewView> {
    const { uow, groups, joinLinks, tokens, clock } = this.deps;
    return uow.run(async (tx) => {
      const link = await joinLinks.findBySecretHash(tx, hashSecret(tokens, secret));
      const group = link ? await groups.findById(tx, link.groupId) : null;
      if (!link || !group) throw joinLinkNotFound();
      const alreadyMember = group.isMember(actor.userId);
      if (!alreadyMember) link.assertUsable(clock.now());
      return { group, alreadyMember };
    });
  }
}
