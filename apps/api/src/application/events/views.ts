import type { DatePollTally } from '../../domain/event/date-poll-tally.js';
import type { Event } from '../../domain/event/event.js';
import type { Group } from '../../domain/group/group.js';
import type { User } from '../../domain/user/user.js';

/** Read models returned by event use cases. The HTTP layer maps them to DTOs. */
export interface EventView {
  event: Event;
  group: Group;
  /** Host and invitees, by ID. */
  people: Map<string, User>;
  viewerId: string;
}

export interface EventSummaryView {
  event: Event;
  host: User;
  viewerId: string;
}

export interface AvailabilityView {
  event: Event;
  tally: DatePollTally;
  people: Map<string, User>;
}
