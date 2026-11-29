import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import type { GameId } from '../game/game.js';
import type { UserId } from '../user/user.js';

export type GameMode = 'fixed' | 'host_list';
export type VoteMethod = 'approval';
export type GameSelectionStatus = 'not_started' | 'voting' | 'voting_closed' | 'decided';

/** Must match the API spec (AddCandidate, ApprovalBallot, SetSelectedGamesRequest). */
export const MAX_CANDIDATES = 20;
export const MIN_VOTING_CANDIDATES = 2;
export const MAX_SELECTED_GAMES = 10;

export interface Candidate {
  id: string;
  gameId: GameId;
  addedById: UserId;
  createdAt: Date;
}

export interface Ballot {
  userId: UserId;
  method: VoteMethod;
  /** Approval: the candidates this voter would happily play. */
  approvedCandidateIds: string[];
  updatedAt: Date;
}

export interface GameSelectionProps {
  mode: GameMode;
  /** Null for `fixed`. */
  voteMethod: VoteMethod | null;
  status: GameSelectionStatus;
  votingDeadline: Date | null;
  liveResults: boolean;
  candidates: Candidate[];
  ballots: Ballot[];
  /** In play order. */
  selectedGameIds: GameId[];
}

export interface GameSelectionSettings {
  mode?: GameMode;
  voteMethod?: VoteMethod;
  votingDeadline?: Date | null;
  liveResults?: boolean;
}

const rule = (code: string, message: string) => new DomainRuleError(code, message);

/**
 * How a game night's games are chosen (feature doc §4.6, Phase 1 scope: `fixed` and
 * `host_list` with approval voting). Lives inside the Event aggregate, which adds the
 * event-level checks (event still open, published before voting, voter is invited).
 *
 *   fixed:     not_started → decided (host picks games; can re-pick)
 *   host_list: not_started → voting → voting_closed → decided (host confirms, may override)
 */
export class GameSelection {
  private constructor(private props: GameSelectionProps) {}

  static initial(settings: GameSelectionSettings = {}): GameSelection {
    const mode = settings.mode ?? 'fixed';
    return new GameSelection({
      mode,
      voteMethod: mode === 'fixed' ? null : (settings.voteMethod ?? 'approval'),
      status: 'not_started',
      votingDeadline: settings.votingDeadline ?? null,
      liveResults: settings.liveResults ?? false,
      candidates: [],
      ballots: [],
      selectedGameIds: [],
    });
  }

  static rehydrate(props: GameSelectionProps): GameSelection {
    return new GameSelection(copy(props));
  }

  get mode(): GameMode {
    return this.props.mode;
  }
  get voteMethod(): VoteMethod | null {
    return this.props.voteMethod;
  }
  get status(): GameSelectionStatus {
    return this.props.status;
  }
  get votingDeadline(): Date | null {
    return this.props.votingDeadline;
  }
  get liveResults(): boolean {
    return this.props.liveResults;
  }
  /** In the order they were added. */
  get candidates(): readonly Readonly<Candidate>[] {
    return [...this.props.candidates].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
  get ballots(): readonly Readonly<Ballot>[] {
    return this.props.ballots;
  }
  get selectedGameIds(): readonly GameId[] {
    return this.props.selectedGameIds;
  }

  ballotOf(userId: UserId): Readonly<Ballot> | null {
    return this.props.ballots.find((b) => b.userId === userId) ?? null;
  }

  /** Results show once voting closes, or during voting if the host chose live results. */
  get resultsVisible(): boolean {
    if (this.props.mode !== 'host_list') return false;
    return (
      this.props.status === 'voting_closed' ||
      this.props.status === 'decided' ||
      (this.props.status === 'voting' && this.props.liveResults)
    );
  }

  /** Every game this selection refers to, for loading game details. */
  get gameIds(): GameId[] {
    return [...new Set([...this.props.candidates.map((c) => c.gameId), ...this.selectedGameIds])];
  }

  // ---- Host ----

  /**
   * Change the settings. The mode and vote method can change until voting opens (or, for
   * `fixed`, at any time); changing the mode starts over.
   */
  configure(settings: GameSelectionSettings): void {
    const modeChanges = settings.mode !== undefined && settings.mode !== this.props.mode;
    const methodChanges =
      settings.voteMethod !== undefined && settings.voteMethod !== this.props.voteMethod;
    if (modeChanges || methodChanges) {
      const locked = this.props.mode === 'host_list' && this.props.status !== 'not_started';
      if (locked) {
        throw rule(
          'GAME_SELECTION_LOCKED',
          "The way games are chosen can't change once voting has opened.",
        );
      }
    }
    if (modeChanges) {
      const mode = settings.mode!;
      this.props = {
        ...this.props,
        mode,
        voteMethod: mode === 'fixed' ? null : (settings.voteMethod ?? 'approval'),
        status: 'not_started',
        candidates: [],
        ballots: [],
        selectedGameIds: [],
      };
    } else if (methodChanges && this.props.mode === 'host_list') {
      this.props.voteMethod = settings.voteMethod!;
    }
    if (settings.votingDeadline !== undefined) this.props.votingDeadline = settings.votingDeadline;
    if (settings.liveResults !== undefined) this.props.liveResults = settings.liveResults;
  }

  addCandidate(candidate: Candidate): void {
    this.assertShortlist();
    this.assertShortlistEditable();
    if (this.props.candidates.some((c) => c.gameId === candidate.gameId)) {
      throw rule('DUPLICATE_CANDIDATE', 'That game is already on the shortlist.');
    }
    if (this.props.candidates.length >= MAX_CANDIDATES) {
      throw rule('TOO_MANY_CANDIDATES', `A shortlist has at most ${MAX_CANDIDATES} games.`);
    }
    this.props.candidates.push({ ...candidate });
  }

  /** Votes for the candidate are dropped. An open vote keeps at least two candidates. */
  removeCandidate(candidateId: string): void {
    this.assertShortlistEditable();
    this.requireCandidate(candidateId);
    if (this.props.status === 'voting' && this.props.candidates.length <= MIN_VOTING_CANDIDATES) {
      throw rule(
        'TOO_FEW_CANDIDATES',
        `An open vote needs at least ${MIN_VOTING_CANDIDATES} games.`,
      );
    }
    this.props.candidates = this.props.candidates.filter((c) => c.id !== candidateId);
    for (const ballot of this.props.ballots) {
      ballot.approvedCandidateIds = ballot.approvedCandidateIds.filter((id) => id !== candidateId);
    }
  }

  hasCandidate(candidateId: string): boolean {
    return this.props.candidates.some((c) => c.id === candidateId);
  }

  /** True when the shortlist is ready to vote on. */
  get canOpenVoting(): boolean {
    return (
      this.props.mode === 'host_list' &&
      this.props.status === 'not_started' &&
      this.props.candidates.length >= MIN_VOTING_CANDIDATES
    );
  }

  openVoting(): void {
    this.assertShortlist();
    if (this.props.status !== 'not_started') {
      throw rule('VOTING_ALREADY_OPENED', 'Voting has already opened for this game night.');
    }
    if (this.props.candidates.length < MIN_VOTING_CANDIDATES) {
      throw rule(
        'TOO_FEW_CANDIDATES',
        `Add at least ${MIN_VOTING_CANDIDATES} games to the shortlist before voting.`,
      );
    }
    this.props.status = 'voting';
  }

  closeVoting(): void {
    if (this.props.status !== 'voting') throw votingNotOpen();
    this.props.status = 'voting_closed';
  }

  /** The host confirms the night's games, in play order. */
  selectGames(gameIds: readonly GameId[]): void {
    if (gameIds.length === 0) {
      throw new DomainValidationError('NO_GAMES_SELECTED', 'Pick at least one game.', 'gameIds');
    }
    if (gameIds.length > MAX_SELECTED_GAMES) {
      throw new DomainValidationError(
        'TOO_MANY_SELECTED_GAMES',
        `Pick at most ${MAX_SELECTED_GAMES} games.`,
        'gameIds',
      );
    }
    if (new Set(gameIds).size !== gameIds.length) {
      throw new DomainValidationError(
        'DUPLICATE_SELECTED_GAME',
        'Each game can be picked once.',
        'gameIds',
      );
    }
    if (this.props.mode === 'host_list') {
      if (this.props.status === 'not_started' || this.props.status === 'voting') {
        throw rule('VOTING_NOT_CLOSED', 'Close voting before confirming the games.');
      }
      const shortlisted = new Set(this.props.candidates.map((c) => c.gameId));
      if (!gameIds.every((id) => shortlisted.has(id))) {
        throw new DomainValidationError(
          'NOT_A_CANDIDATE',
          'Pick games from the shortlist.',
          'gameIds',
        );
      }
    }
    this.props.selectedGameIds = [...gameIds];
    this.props.status = 'decided';
  }

  // ---- Voters (BR-10: one ballot each, changeable until voting closes) ----

  castApprovalBallot(userId: UserId, approvedCandidateIds: readonly string[], now: Date): void {
    if (this.props.status !== 'voting') throw votingNotOpen();
    if (new Set(approvedCandidateIds).size !== approvedCandidateIds.length) {
      throw new DomainValidationError(
        'DUPLICATE_VOTE',
        'Each game can be ticked once.',
        'approvedCandidateIds',
      );
    }
    if (!approvedCandidateIds.every((id) => this.hasCandidate(id))) {
      throw new DomainValidationError(
        'UNKNOWN_CANDIDATE',
        'One of the games is not on the shortlist.',
        'approvedCandidateIds',
      );
    }
    this.props.ballots = [
      ...this.props.ballots.filter((b) => b.userId !== userId),
      {
        userId,
        method: 'approval',
        approvedCandidateIds: [...approvedCandidateIds],
        updatedAt: now,
      },
    ];
  }

  /** A voter is no longer invited: their ballot goes. */
  removeVoter(userId: UserId): void {
    this.props.ballots = this.props.ballots.filter((b) => b.userId !== userId);
  }

  toProps(): GameSelectionProps {
    return copy(this.props);
  }

  private assertShortlist(): void {
    if (this.props.mode !== 'host_list') {
      throw rule('NOT_A_SHORTLIST', 'This game night has no shortlist: the host picks the game.');
    }
  }

  private assertShortlistEditable(): void {
    if (this.props.status !== 'not_started' && this.props.status !== 'voting') {
      throw rule('VOTING_CLOSED', 'The shortlist is final once voting closes.');
    }
  }

  private requireCandidate(candidateId: string): Candidate {
    const candidate = this.props.candidates.find((c) => c.id === candidateId);
    if (!candidate) {
      // Use cases answer 404 for a candidate in the URL.
      throw new DomainValidationError('UNKNOWN_CANDIDATE', 'That game is not on the shortlist.');
    }
    return candidate;
  }
}

function votingNotOpen() {
  return rule('VOTING_NOT_OPEN', 'Voting is not open for this game night.');
}

function copy(props: GameSelectionProps): GameSelectionProps {
  return {
    ...props,
    candidates: props.candidates.map((c) => ({ ...c })),
    ballots: props.ballots.map((b) => ({
      ...b,
      approvedCandidateIds: [...b.approvedCandidateIds],
    })),
    selectedGameIds: [...props.selectedGameIds],
  };
}
