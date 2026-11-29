import { tallyVotes } from '../../domain/event/vote-tally.js';
import type { Actor } from '../auth.js';
import { assertIsHost, assertIsInvitee } from '../authz/event-policy.js';
import { NotFoundError } from '../errors.js';
import { gamesById, requireVisibleGames } from '../games/shared.js';
import type { IdGenerator } from '../ports/id-generator.js';
import { loadVisibleEvent, runEventCommand, type EventDeps } from './shared.js';
import type { EventView, VoteResultsView } from './views.js';

/** Game selection (feature doc §4.6). Host commands bump the ETag; ballots don't. */

export class AddCandidate {
  constructor(private readonly deps: EventDeps & { ids: IdGenerator }) {}

  execute(actor: Actor, cmd: { eventId: string; gameId: string }): Promise<EventView> {
    return runEventCommand(this.deps, actor, cmd.eventId, async ({ event, now, tx }) => {
      assertIsHost(event, actor);
      await requireVisibleGames(this.deps.games, tx, [cmd.gameId], actor.userId);
      event.addCandidate(
        { id: this.deps.ids.newId(), gameId: cmd.gameId, addedById: actor.userId, createdAt: now },
        now,
      );
    });
  }
}

export class RemoveCandidate {
  constructor(private readonly deps: EventDeps) {}

  async execute(actor: Actor, cmd: { eventId: string; candidateId: string }): Promise<void> {
    await runEventCommand(this.deps, actor, cmd.eventId, ({ event, now }) => {
      assertIsHost(event, actor);
      if (!event.gameSelection.hasCandidate(cmd.candidateId)) {
        throw new NotFoundError('CANDIDATE_NOT_FOUND', 'That game is not on the shortlist.');
      }
      event.removeCandidate(cmd.candidateId, now);
    });
  }
}

export class OpenVoting {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, eventId: string): Promise<EventView> {
    return runEventCommand(this.deps, actor, eventId, async ({ event, group, now, tx }) => {
      assertIsHost(event, actor);
      event.openVoting(now);
      await this.deps.notifier.notify(tx, {
        type: 'voting_opened',
        actorId: actor.userId,
        group,
        event,
      });
    });
  }
}

export class CloseVoting {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, eventId: string): Promise<EventView> {
    return runEventCommand(this.deps, actor, eventId, ({ event, now }) => {
      assertIsHost(event, actor);
      event.closeVoting(now);
    });
  }
}

/** BR-3: the host chooses the winners (or overrides the vote). */
export class SetSelectedGames {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, cmd: { eventId: string; gameIds: string[] }): Promise<EventView> {
    return runEventCommand(this.deps, actor, cmd.eventId, async ({ event, group, now, tx }) => {
      assertIsHost(event, actor);
      if (event.gameSelection.mode === 'fixed') {
        await requireVisibleGames(this.deps.games, tx, cmd.gameIds, actor.userId);
      }
      event.selectGames(cmd.gameIds, now);
      if (event.status !== 'draft') {
        const games = await gamesById(this.deps.games, tx, cmd.gameIds);
        await this.deps.notifier.notify(tx, {
          type: 'games_decided',
          actorId: actor.userId,
          group,
          event,
          gameNames: cmd.gameIds.flatMap((id) => games.get(id)?.name ?? []),
        });
      }
    });
  }
}

/** BR-10: one ballot per invitee, replaceable until voting closes. */
export class CastBallot {
  constructor(private readonly deps: EventDeps) {}

  execute(
    actor: Actor,
    cmd: { eventId: string; ballot: { method: 'approval'; approvedCandidateIds: string[] } },
  ): Promise<EventView> {
    return runEventCommand(
      this.deps,
      actor,
      cmd.eventId,
      ({ event, now }) => {
        assertIsInvitee(event, actor);
        event.castApprovalBallot(actor.userId, cmd.ballot.approvedCandidateIds, now);
      },
      { save: 'responses' },
    );
  }
}

/** Anyone who can see the event; the tally itself is hidden until voting closes (or live). */
export class GetVoteResults {
  constructor(private readonly deps: Omit<EventDeps, 'clock'>) {}

  execute(actor: Actor, eventId: string): Promise<VoteResultsView> {
    return this.deps.uow.run(async (tx) => {
      const { event } = await loadVisibleEvent(this.deps, tx, actor, eventId);
      const selection = event.gameSelection;
      const visible = selection.resultsVisible;
      const games = visible ? await gamesById(this.deps.games, tx, selection.gameIds) : new Map();
      return { event, tally: visible ? tallyVotes(selection) : null, visible, games };
    });
  }
}
