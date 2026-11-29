import { JoinLink } from '../../domain/group/join-link.js';
import type { Actor } from '../auth.js';
import { assertCanManageInvites, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { JoinLinkRepository } from '../ports/join-link-repository.js';
import type { SecretTokens } from '../ports/secret-tokens.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import type { CreatedJoinLinkView } from '../groups/views.js';
import { hashSecret } from './shared.js';

export class CreateJoinLink {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      joinLinks: JoinLinkRepository;
      users: UserRepository;
      tokens: SecretTokens;
      clock: Clock;
      ids: IdGenerator;
    },
  ) {}

  async execute(
    actor: Actor,
    cmd: { groupId: string; expiresAt?: Date | null; maxUses?: number | null },
  ): Promise<CreatedJoinLinkView> {
    const { uow, groups, joinLinks, users, tokens, clock, ids } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertCanManageInvites(group, actor);

      const now = clock.now();
      const token = tokens.newToken();
      const code = tokens.newCode();
      const link = JoinLink.create({
        id: ids.newId(),
        groupId: group.id,
        tokenHash: hashSecret(tokens, token),
        codeHash: hashSecret(tokens, code),
        createdById: actor.userId,
        expiresAt: cmd.expiresAt,
        maxUses: cmd.maxUses,
        now,
      });
      await joinLinks.create(tx, link);
      const createdBy = (await users.findById(tx, actor.userId))!;
      return { link, status: link.statusAt(now), createdBy, token, code };
    });
  }
}
