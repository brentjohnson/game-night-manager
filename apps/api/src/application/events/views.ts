import type { DatePollTally } from '../../domain/event/date-poll-tally.js';
import type { Event } from '../../domain/event/event.js';
import type { VoteTally } from '../../domain/event/vote-tally.js';
import type { Game } from '../../domain/game/game.js';
import type { Group } from '../../domain/group/group.js';
import type { User } from '../../domain/user/user.js';

/** Read models returned by event use cases. The HTTP layer maps them to DTOs. */
export interface EventView {
  event: Event;
  group: Group;
  /** Host, invitees and whoever added a candidate, by ID. */
  people: Map<string, User>;
  /** Candidates' and selected games, by ID. */
  games: Map<string, Game>;
  viewerId: string;
}

export interface EventSummaryView {
  event: Event;
  host: User;
  selectedGames: Game[];
  viewerId: string;
}

export interface AvailabilityView {
  event: Event;
  tally: DatePollTally;
  people: Map<string, User>;
}

export interface VoteResultsView {
  event: Event;
  /** Null when the results are hidden or there is no vote (`fixed`). */
  tally: VoteTally | null;
  visible: boolean;
  games: Map<string, Game>;
}
