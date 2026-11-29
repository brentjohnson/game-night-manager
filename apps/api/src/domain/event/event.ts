import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import { parseTimeZone } from '../shared/time-zone.js';
import {
  GameSelection,
  type Candidate,
  type GameSelectionProps,
  type GameSelectionSettings,
} from './game-selection.js';
import type { GameId } from '../game/game.js';
import type { GroupId } from '../group/group.js';
import type { UserId } from '../user/user.js';

export type EventId = string;
export type EventStatus = 'draft' | 'date_polling' | 'scheduled' | 'completed' | 'cancelled';
export type Availability = 'yes' | 'if_needed' | 'no';
export type Rsvp = 'pending' | 'going' | 'maybe' | 'declined';

/** Must match the API spec (EventTitle, EventDescription, EventLocation, CreateEventRequest). */
export const EVENT_TITLE_MAX = 100;
export const EVENT_DESCRIPTION_MAX = 2000;
export const EVENT_LOCATION_MAX = 200;
export const MAX_DATE_OPTIONS = 10;
export const DEFAULT_EVENT_TITLE = 'Game Night';

export interface DateOption {
  id: string;
  startsAt: Date;
  endsAt: Date | null;
}

export interface Invitee {
  userId: UserId;
  rsvp: Rsvp;
  rsvpAt: Date | null;
}

export interface AvailabilityResponse {
  dateOptionId: string;
  userId: UserId;
  availability: Availability;
  updatedAt: Date;
}

export interface EventProps {
  id: EventId;
  groupId: GroupId;
  hostId: UserId;
  title: string;
  description: string | null;
  location: string | null;
  timeZone: string;
  status: EventStatus;
  availabilityDeadline: Date | null;
  confirmedDateOptionId: string | null;
  dateOptions: DateOption[];
  invitees: Invitee[];
  availability: AvailabilityResponse[];
  gameSelection: GameSelectionProps;
  createdAt: Date;
  updatedAt: Date;
  /** Optimistic-concurrency version of the host-managed fields, exposed as the ETag. */
  version: number;
}

export interface CreateEventInput {
  id: EventId;
  groupId: GroupId;
  hostId: UserId;
  title?: string;
  description?: string | null;
  location?: string | null;
  timeZone: string;
  inviteeIds: readonly UserId[];
  dateOptions: readonly DateOption[];
  availabilityDeadline?: Date | null;
  gameSelection?: GameSelectionSettings;
  now: Date;
}

const rule = (code: string, message: string) => new DomainRuleError(code, message);

function parseTitle(value: string | undefined): string {
  const trimmed = (value ?? DEFAULT_EVENT_TITLE).trim();
  if (trimmed.length === 0 || trimmed.length > EVENT_TITLE_MAX) {
    throw new DomainValidationError(
      'INVALID_EVENT_TITLE',
      `Titles are 1–${EVENT_TITLE_MAX} characters.`,
      'title',
    );
  }
  return trimmed;
}

function parseText(
  value: string | null | undefined,
  max: number,
  code: string,
  field: string,
): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed.length > max) {
    throw new DomainValidationError(code, `At most ${max} characters.`, field);
  }
  return trimmed.length === 0 ? null : trimmed;
}

function checkDateOption(option: DateOption, now: Date): void {
  if (option.startsAt.getTime() <= now.getTime()) {
    throw new DomainValidationError(
      'DATE_OPTION_IN_PAST',
      'Proposed dates must be in the future.',
      'startsAt',
    );
  }
  if (option.endsAt && option.endsAt.getTime() <= option.startsAt.getTime()) {
    throw new DomainValidationError(
      'INVALID_DATE_OPTION',
      'The end time must be after the start time.',
      'endsAt',
    );
  }
}

const RSVP_FROM_AVAILABILITY: Record<Availability, Rsvp> = {
  yes: 'going',
  if_needed: 'maybe',
  no: 'declined',
};

/**
 * The Event aggregate: a game night with its invitees, proposed dates, availability answers
 * and RSVPs. It enforces the lifecycle in feature doc §4.5.2:
 *
 *   draft → date_polling (2+ options) | scheduled (1 option)
 *   date_polling → scheduled (host confirms a date)
 *   scheduled → completed
 *   draft | date_polling | scheduled → cancelled
 *
 * Game selection (§4.6) runs alongside, in its own GameSelection; voting needs a published
 * event, and ballots, like availability and RSVPs, are invitee responses.
 *
 * Who may do what (host, invitee, group admin) is checked by application policies.
 * Group membership of invitees (BR-1) is checked by use cases against the Group aggregate.
 */
export class Event {
  private readonly selection: GameSelection;

  private constructor(private props: EventProps) {
    this.selection = GameSelection.rehydrate(props.gameSelection);
  }

  static create(input: CreateEventInput): Event {
    if (input.dateOptions.length > MAX_DATE_OPTIONS) throw tooManyOptions();
    input.dateOptions.forEach((o) => checkDateOption(o, input.now));
    assertDistinctStarts(input.dateOptions);
    const inviteeIds = new Set([input.hostId, ...input.inviteeIds]);
    return new Event({
      id: input.id,
      groupId: input.groupId,
      hostId: input.hostId,
      title: parseTitle(input.title),
      description: parseText(
        input.description,
        EVENT_DESCRIPTION_MAX,
        'INVALID_EVENT_DESCRIPTION',
        'description',
      ),
      location: parseText(input.location, EVENT_LOCATION_MAX, 'INVALID_EVENT_LOCATION', 'location'),
      timeZone: parseTimeZone(input.timeZone),
      status: 'draft',
      availabilityDeadline: input.availabilityDeadline ?? null,
      confirmedDateOptionId: null,
      dateOptions: input.dateOptions.map((o) => ({ ...o })),
      invitees: [...inviteeIds].map((userId) => ({ userId, rsvp: 'pending', rsvpAt: null })),
      availability: [],
      gameSelection: GameSelection.initial(input.gameSelection).toProps(),
      createdAt: input.now,
      updatedAt: input.now,
      version: 0,
    });
  }

  static rehydrate(props: EventProps): Event {
    return new Event({
      ...props,
      dateOptions: props.dateOptions.map((o) => ({ ...o })),
      invitees: props.invitees.map((i) => ({ ...i })),
      availability: props.availability.map((a) => ({ ...a })),
    });
  }

  // ---- Reading ----

  get id(): EventId {
    return this.props.id;
  }
  get groupId(): GroupId {
    return this.props.groupId;
  }
  get hostId(): UserId {
    return this.props.hostId;
  }
  get title(): string {
    return this.props.title;
  }
  get description(): string | null {
    return this.props.description;
  }
  get location(): string | null {
    return this.props.location;
  }
  get timeZone(): string {
    return this.props.timeZone;
  }
  get status(): EventStatus {
    return this.props.status;
  }
  get availabilityDeadline(): Date | null {
    return this.props.availabilityDeadline;
  }
  get confirmedDateOptionId(): string | null {
    return this.props.confirmedDateOptionId;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }
  get version(): number {
    return this.props.version;
  }

  /** Sorted by start time. */
  get dateOptions(): readonly Readonly<DateOption>[] {
    return [...this.props.dateOptions].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }

  get invitees(): readonly Readonly<Invitee>[] {
    return this.props.invitees;
  }

  get availability(): readonly Readonly<AvailabilityResponse>[] {
    return this.props.availability;
  }

  /** The confirmed date option, once there is one. */
  get confirmedDate(): Readonly<DateOption> | null {
    const id = this.props.confirmedDateOptionId;
    return id ? (this.props.dateOptions.find((o) => o.id === id) ?? null) : null;
  }

  /** Not completed or cancelled: still something people can respond to. */
  get isOpen(): boolean {
    return ['draft', 'date_polling', 'scheduled'].includes(this.props.status);
  }

  isInvitee(userId: UserId): boolean {
    return this.props.invitees.some((i) => i.userId === userId);
  }

  rsvpOf(userId: UserId): Rsvp | null {
    return this.props.invitees.find((i) => i.userId === userId)?.rsvp ?? null;
  }

  answersOf(userId: UserId): readonly Readonly<AvailabilityResponse>[] {
    return this.props.availability.filter((a) => a.userId === userId);
  }

  /** True when the user has marked every date option. */
  hasAnsweredAllDates(userId: UserId): boolean {
    const answered = new Set(this.answersOf(userId).map((a) => a.dateOptionId));
    return (
      this.props.dateOptions.length > 0 && this.props.dateOptions.every((o) => answered.has(o.id))
    );
  }

  get respondedCount(): number {
    return this.props.invitees.filter((i) => this.hasAnsweredAllDates(i.userId)).length;
  }

  /** A read-only copy; change it through the event's methods. */
  get gameSelection(): GameSelection {
    return GameSelection.rehydrate(this.selection.toProps());
  }

  // ---- Host actions ----

  edit(
    changes: {
      title?: string;
      description?: string | null;
      location?: string | null;
      timeZone?: string;
      availabilityDeadline?: Date | null;
    },
    now: Date,
  ): void {
    this.assertOpen();
    if (changes.title !== undefined) this.props.title = parseTitle(changes.title);
    if (changes.description !== undefined) {
      this.props.description = parseText(
        changes.description,
        EVENT_DESCRIPTION_MAX,
        'INVALID_EVENT_DESCRIPTION',
        'description',
      );
    }
    if (changes.location !== undefined) {
      this.props.location = parseText(
        changes.location,
        EVENT_LOCATION_MAX,
        'INVALID_EVENT_LOCATION',
        'location',
      );
    }
    if (changes.timeZone !== undefined) this.props.timeZone = parseTimeZone(changes.timeZone);
    if (changes.availabilityDeadline !== undefined) {
      this.props.availabilityDeadline = changes.availabilityDeadline;
    }
    this.touch(now);
  }

  /** Replace the invitee set. The host always stays; removed invitees lose their answers. */
  setInvitees(userIds: readonly UserId[], now: Date): void {
    this.assertOpen();
    const wanted = new Set([this.props.hostId, ...userIds]);
    const kept = this.props.invitees.filter((i) => wanted.has(i.userId));
    const keptIds = new Set(kept.map((i) => i.userId));
    const added = [...wanted]
      .filter((id) => !keptIds.has(id))
      .map((userId): Invitee => ({ userId, rsvp: 'pending', rsvpAt: null }));
    this.props.invitees = [...kept, ...added];
    this.props.availability = this.props.availability.filter((a) => wanted.has(a.userId));
    for (const ballot of this.selection.ballots) {
      if (!wanted.has(ballot.userId)) this.selection.removeVoter(ballot.userId);
    }
    this.touch(now);
  }

  /** BR-5: someone left the group. The host can't be removed this way (cancel instead). */
  removeInvitee(userId: UserId, now: Date): void {
    if (userId === this.props.hostId) {
      throw rule('HOST_MUST_STAY_INVITED', 'The host is always invited.');
    }
    if (!this.isInvitee(userId)) return;
    this.props.invitees = this.props.invitees.filter((i) => i.userId !== userId);
    this.props.availability = this.props.availability.filter((a) => a.userId !== userId);
    this.selection.removeVoter(userId);
    this.touch(now);
  }

  addDateOption(option: DateOption, now: Date): void {
    this.assertDateUndecided();
    if (this.props.dateOptions.length >= MAX_DATE_OPTIONS) throw tooManyOptions();
    checkDateOption(option, now);
    assertDistinctStarts([...this.props.dateOptions, option]);
    this.props.dateOptions.push({ ...option });
    this.touch(now);
  }

  /** Withdraw a proposed date. Its answers go with it. A poll keeps at least one option. */
  removeDateOption(optionId: string, now: Date): void {
    this.assertDateUndecided();
    this.requireOption(optionId);
    if (this.props.status === 'date_polling' && this.props.dateOptions.length === 1) {
      throw rule(
        'LAST_DATE_OPTION',
        'A date poll needs at least one date. Add another before removing this one.',
      );
    }
    this.props.dateOptions = this.props.dateOptions.filter((o) => o.id !== optionId);
    this.props.availability = this.props.availability.filter((a) => a.dateOptionId !== optionId);
    this.touch(now);
  }

  publish(now: Date): void {
    if (this.props.status !== 'draft') {
      throw rule('EVENT_NOT_DRAFT', 'Only drafts can be published.');
    }
    const [only, ...rest] = this.props.dateOptions;
    if (!only) {
      throw rule('NO_DATE_OPTIONS', 'Propose at least one date before publishing.');
    }
    if (rest.length === 0) {
      // One date: skip the poll and go straight to RSVPs.
      this.props.status = 'scheduled';
      this.props.confirmedDateOptionId = only.id;
    } else {
      this.props.status = 'date_polling';
    }
    // A ready shortlist goes to the vote along with the date poll.
    if (this.selection.canOpenVoting) this.selection.openVoting();
    this.touch(now);
  }

  /** The host picks the final date. RSVPs are pre-filled from availability, all editable. */
  confirmDate(optionId: string, now: Date): void {
    if (this.props.status !== 'date_polling') {
      throw rule('EVENT_NOT_POLLING', 'Dates can only be confirmed while the date poll is open.');
    }
    this.requireOption(optionId);
    this.props.status = 'scheduled';
    this.props.confirmedDateOptionId = optionId;
    for (const invitee of this.props.invitees) {
      const answer = this.props.availability.find(
        (a) => a.userId === invitee.userId && a.dateOptionId === optionId,
      );
      invitee.rsvp = answer ? RSVP_FROM_AVAILABILITY[answer.availability] : 'pending';
      invitee.rsvpAt = answer ? now : null;
    }
    this.touch(now);
  }

  cancel(now: Date): void {
    this.assertOpen();
    this.props.status = 'cancelled';
    this.touch(now);
  }

  complete(now: Date): void {
    if (this.props.status !== 'scheduled') {
      throw rule('EVENT_NOT_SCHEDULED', 'Only scheduled game nights can be marked as played.');
    }
    if (this.confirmedDate!.startsAt.getTime() > now.getTime()) {
      throw rule('EVENT_NOT_STARTED', "This game night hasn't started yet.");
    }
    this.props.status = 'completed';
    this.touch(now);
  }

  // ---- Game selection: host ----

  configureGameSelection(settings: GameSelectionSettings, now: Date): void {
    this.assertOpen();
    this.selection.configure(settings);
    this.touch(now);
  }

  addCandidate(candidate: Candidate, now: Date): void {
    this.assertOpen();
    this.selection.addCandidate(candidate);
    this.touch(now);
  }

  removeCandidate(candidateId: string, now: Date): void {
    this.assertOpen();
    this.selection.removeCandidate(candidateId);
    this.touch(now);
  }

  openVoting(now: Date): void {
    this.assertOpen();
    if (this.props.status === 'draft') {
      throw rule('EVENT_NOT_PUBLISHED', 'Publish the game night before opening the vote.');
    }
    this.selection.openVoting();
    this.touch(now);
  }

  closeVoting(now: Date): void {
    this.assertOpen();
    this.selection.closeVoting();
    this.touch(now);
  }

  selectGames(gameIds: readonly GameId[], now: Date): void {
    this.assertOpen();
    this.selection.selectGames(gameIds);
    this.touch(now);
  }

  // ---- Invitee responses (do not change the version: they aren't host edits) ----

  /** BR-10: one approval ballot per invitee, replaceable while voting is open. */
  castApprovalBallot(userId: UserId, approvedCandidateIds: readonly string[], now: Date): void {
    this.assertOpen();
    this.requireInvitee(userId);
    this.selection.castApprovalBallot(userId, approvedCandidateIds, now);
  }

  /** Replace an invitee's answers. Only while the poll is open (BR-4). */
  setAvailability(
    userId: UserId,
    answers: readonly { dateOptionId: string; availability: Availability }[],
    now: Date,
  ): void {
    if (this.props.status !== 'date_polling') {
      throw rule(
        'AVAILABILITY_CLOSED',
        'Availability can only be changed while the date poll is open.',
      );
    }
    this.requireInvitee(userId);
    const seen = new Set<string>();
    for (const answer of answers) {
      if (!this.props.dateOptions.some((o) => o.id === answer.dateOptionId)) {
        throw new DomainValidationError(
          'UNKNOWN_DATE_OPTION',
          'One of the answers is for a date that is not part of this event.',
          'answers',
        );
      }
      if (seen.has(answer.dateOptionId)) {
        throw new DomainValidationError(
          'DUPLICATE_ANSWER',
          'Each date can be answered only once.',
          'answers',
        );
      }
      seen.add(answer.dateOptionId);
    }
    this.props.availability = [
      ...this.props.availability.filter((a) => a.userId !== userId),
      ...answers.map((a) => ({ ...a, userId, updatedAt: now })),
    ];
  }

  /** RSVPs are open once a date is confirmed, until the event starts (BR-4). */
  setRsvp(userId: UserId, rsvp: Exclude<Rsvp, 'pending'>, now: Date): void {
    if (this.props.status !== 'scheduled') {
      throw rule('RSVP_CLOSED', 'RSVPs open once a date is confirmed.');
    }
    if (this.confirmedDate!.startsAt.getTime() <= now.getTime()) {
      throw rule('RSVP_CLOSED', 'This game night has already started.');
    }
    const invitee = this.requireInvitee(userId);
    invitee.rsvp = rsvp;
    invitee.rsvpAt = now;
  }

  // ---- Persistence ----

  markSaved(version: number): void {
    this.props.version = version;
  }

  toProps(): Readonly<EventProps> {
    return Event.rehydrate({ ...this.props, gameSelection: this.selection.toProps() }).props;
  }

  private requireOption(optionId: string): DateOption {
    const option = this.props.dateOptions.find((o) => o.id === optionId);
    if (!option) {
      // Use cases answer 404 for a missing option in the URL; in a body it's a bad value.
      throw new DomainValidationError(
        'UNKNOWN_DATE_OPTION',
        'That date is not part of this event.',
        'dateOptionId',
      );
    }
    return option;
  }

  private requireInvitee(userId: UserId): Invitee {
    const invitee = this.props.invitees.find((i) => i.userId === userId);
    if (!invitee) throw rule('NOT_INVITED', "You aren't invited to this game night.");
    return invitee;
  }

  private assertOpen(): void {
    if (!this.isOpen) {
      throw rule('EVENT_CLOSED', `This game night is ${this.props.status} and can't be changed.`);
    }
  }

  private assertDateUndecided(): void {
    if (this.props.status !== 'draft' && this.props.status !== 'date_polling') {
      throw rule('DATE_ALREADY_CONFIRMED', 'Dates can only be changed before one is confirmed.');
    }
  }

  private touch(now: Date): void {
    this.props.updatedAt = now;
  }
}

function tooManyOptions() {
  return new DomainValidationError(
    'TOO_MANY_DATE_OPTIONS',
    `Propose at most ${MAX_DATE_OPTIONS} dates.`,
    'dateOptions',
  );
}

function assertDistinctStarts(options: readonly DateOption[]): void {
  const starts = options.map((o) => o.startsAt.getTime());
  if (new Set(starts).size !== starts.length) {
    throw new DomainValidationError(
      'DUPLICATE_DATE_OPTION',
      'Each proposed date must start at a different time.',
      'dateOptions',
    );
  }
}
