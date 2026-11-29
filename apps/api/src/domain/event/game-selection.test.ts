import { describe, expect, it } from 'vitest';
import { Event, type DateOption } from './event.js';
import type { GameSelectionSettings } from './game-selection.js';
import { tallyVotes } from './vote-tally.js';

const now = new Date('2026-11-28T20:00:00Z');
const at = (days: number) => new Date(now.getTime() + days * 86_400_000);
const opt = (id: string, days: number): DateOption => ({ id, startsAt: at(days), endsAt: null });

function newEvent(
  gameSelection: GameSelectionSettings = { mode: 'host_list' },
  dates = [opt('d1', 5)],
) {
  return Event.create({
    id: 'e1',
    groupId: 'g1',
    hostId: 'host',
    timeZone: 'UTC',
    inviteeIds: ['ann', 'ben', 'cat'],
    dateOptions: dates,
    gameSelection,
    now,
  });
}

let seq = 0;
const add = (event: Event, gameId: string) => {
  const id = `c-${gameId}`;
  event.addCandidate(
    { id, gameId, addedById: 'host', createdAt: new Date(now.getTime() + seq++) },
    now,
  );
  return id;
};

const codeOf = (fn: () => void) => {
  try {
    fn();
  } catch (err) {
    return (err as { code: string }).code;
  }
  throw new Error('expected an error');
};

/** Published, with a shortlist of Azul, Brass and Cascadia and voting open. */
function voting() {
  const event = newEvent();
  ['azul', 'brass', 'cascadia'].forEach((g) => add(event, g));
  event.publish(now);
  return event;
}

describe('defaults', () => {
  it('is a fixed pick with nothing chosen yet', () => {
    const gs = Event.create({
      id: 'e',
      groupId: 'g',
      hostId: 'h',
      timeZone: 'UTC',
      inviteeIds: [],
      dateOptions: [],
      now,
    }).gameSelection;
    expect([gs.mode, gs.voteMethod, gs.status, gs.liveResults]).toEqual([
      'fixed',
      null,
      'not_started',
      false,
    ]);
  });

  it('a shortlist votes by approval', () => {
    expect(newEvent().gameSelection.voteMethod).toBe('approval');
  });
});

describe('fixed', () => {
  it('is decided as soon as the host picks, and can be re-picked', () => {
    const event = newEvent({ mode: 'fixed' });
    event.selectGames(['azul', 'brass'], now);
    expect(event.gameSelection.status).toBe('decided');
    event.selectGames(['cascadia'], now);
    expect(event.gameSelection.selectedGameIds).toEqual(['cascadia']);
  });

  it('has no shortlist', () => {
    expect(codeOf(() => add(newEvent({ mode: 'fixed' }), 'azul'))).toBe('NOT_A_SHORTLIST');
  });

  it.each([
    [[], 'NO_GAMES_SELECTED'],
    [['a', 'a'], 'DUPLICATE_SELECTED_GAME'],
    [Array.from({ length: 11 }, (_, i) => `g${i}`), 'TOO_MANY_SELECTED_GAMES'],
  ])('rejects picking %j', (ids, code) => {
    expect(codeOf(() => newEvent({ mode: 'fixed' }).selectGames(ids, now))).toBe(code);
  });
});

describe('shortlist', () => {
  it('rejects duplicates and caps the list at 20', () => {
    const event = newEvent();
    add(event, 'azul');
    expect(codeOf(() => add(event, 'azul'))).toBe('DUPLICATE_CANDIDATE');
    for (let i = 0; i < 19; i++) add(event, `g${i}`);
    expect(codeOf(() => add(event, 'one-more'))).toBe('TOO_MANY_CANDIDATES');
  });

  it('opens voting on publish when it has two or more games', () => {
    expect(voting().gameSelection.status).toBe('voting');
    const short = newEvent();
    add(short, 'azul');
    short.publish(now);
    expect(short.gameSelection.status).toBe('not_started');
    expect(codeOf(() => short.openVoting(now))).toBe('TOO_FEW_CANDIDATES');
    add(short, 'brass');
    short.openVoting(now);
    expect(short.gameSelection.status).toBe('voting');
    expect(codeOf(() => short.openVoting(now))).toBe('VOTING_ALREADY_OPENED');
  });

  it('opens voting during the date poll too', () => {
    const event = newEvent({ mode: 'host_list' }, [opt('d1', 5), opt('d2', 6)]);
    add(event, 'azul');
    add(event, 'brass');
    event.publish(now);
    expect([event.status, event.gameSelection.status]).toEqual(['date_polling', 'voting']);
  });

  it("can't open voting on a draft", () => {
    const event = newEvent();
    add(event, 'azul');
    add(event, 'brass');
    expect(codeOf(() => event.openVoting(now))).toBe('EVENT_NOT_PUBLISHED');
  });
});

describe('voting (BR-10)', () => {
  it('keeps one ballot per invitee and lets them change it', () => {
    const event = voting();
    event.castApprovalBallot('ann', ['c-azul'], now);
    event.castApprovalBallot('ann', ['c-brass', 'c-cascadia'], now);
    event.castApprovalBallot('ben', [], now);
    const gs = event.gameSelection;
    expect(gs.ballots).toHaveLength(2);
    expect(gs.ballotOf('ann')?.approvedCandidateIds).toEqual(['c-brass', 'c-cascadia']);
  });

  it('checks the ballot and the voter', () => {
    const event = voting();
    expect(codeOf(() => event.castApprovalBallot('ann', ['nope'], now))).toBe('UNKNOWN_CANDIDATE');
    expect(codeOf(() => event.castApprovalBallot('ann', ['c-azul', 'c-azul'], now))).toBe(
      'DUPLICATE_VOTE',
    );
    expect(codeOf(() => event.castApprovalBallot('zed', [], now))).toBe('NOT_INVITED');
    expect(codeOf(() => newEvent().castApprovalBallot('ann', [], now))).toBe('VOTING_NOT_OPEN');
  });

  it('drops votes for a removed game, keeping at least two to vote on', () => {
    const event = voting();
    event.castApprovalBallot('ann', ['c-azul', 'c-brass'], now);
    event.removeCandidate('c-azul', now);
    expect(event.gameSelection.ballotOf('ann')?.approvedCandidateIds).toEqual(['c-brass']);
    expect(codeOf(() => event.removeCandidate('c-brass', now))).toBe('TOO_FEW_CANDIDATES');
  });

  it('drops the ballots of people no longer invited (BR-5)', () => {
    const event = voting();
    event.castApprovalBallot('ann', ['c-azul'], now);
    event.castApprovalBallot('ben', ['c-azul'], now);
    event.removeInvitee('ann', now);
    event.setInvitees(['cat'], now);
    expect(event.gameSelection.ballots).toEqual([]);
  });

  it('hides results until voting closes, unless they are live', () => {
    const event = voting();
    expect(event.gameSelection.resultsVisible).toBe(false);
    event.configureGameSelection({ liveResults: true }, now);
    expect(event.gameSelection.resultsVisible).toBe(true);
  });
});

describe('closing and deciding', () => {
  it('freezes ballots and the shortlist, then the host confirms from the shortlist', () => {
    const event = voting();
    event.closeVoting(now);
    expect(event.gameSelection.resultsVisible).toBe(true);
    expect(codeOf(() => event.castApprovalBallot('ann', [], now))).toBe('VOTING_NOT_OPEN');
    expect(codeOf(() => add(event, 'dune'))).toBe('VOTING_CLOSED');
    expect(codeOf(() => event.selectGames(['dune'], now))).toBe('NOT_A_CANDIDATE');
    event.selectGames(['brass', 'azul'], now);
    expect(event.gameSelection.status).toBe('decided');
    expect(event.gameSelection.selectedGameIds).toEqual(['brass', 'azul']);
  });

  it('needs voting closed before confirming', () => {
    expect(codeOf(() => voting().selectGames(['azul'], now))).toBe('VOTING_NOT_CLOSED');
    expect(codeOf(() => newEvent().closeVoting(now))).toBe('VOTING_NOT_OPEN');
  });
});

describe('settings', () => {
  it('changing the mode starts over, until voting opens', () => {
    const event = newEvent();
    add(event, 'azul');
    event.configureGameSelection({ mode: 'fixed' }, now);
    expect(event.gameSelection.candidates).toEqual([]);
    expect(event.gameSelection.voteMethod).toBeNull();

    const open = voting();
    expect(codeOf(() => open.configureGameSelection({ mode: 'fixed' }, now))).toBe(
      'GAME_SELECTION_LOCKED',
    );
    open.configureGameSelection({ votingDeadline: at(3), liveResults: true }, now);
    expect(open.gameSelection.votingDeadline).toEqual(at(3));
  });

  it('a fixed pick can switch to a shortlist even after deciding', () => {
    const event = newEvent({ mode: 'fixed' });
    event.selectGames(['azul'], now);
    event.configureGameSelection({ mode: 'host_list' }, now);
    expect([event.gameSelection.status, event.gameSelection.selectedGameIds]).toEqual([
      'not_started',
      [],
    ]);
  });

  it('is frozen once the event is cancelled', () => {
    const event = voting();
    event.cancel(now);
    expect(codeOf(() => event.castApprovalBallot('ann', [], now))).toBe('EVENT_CLOSED');
    expect(codeOf(() => event.closeVoting(now))).toBe('EVENT_CLOSED');
  });
});

describe('tallyVotes (approval)', () => {
  it('counts approvals, best first, with shared ranks for ties', () => {
    const event = voting();
    event.castApprovalBallot('ann', ['c-brass', 'c-cascadia'], now);
    event.castApprovalBallot('ben', ['c-brass', 'c-azul'], now);
    event.castApprovalBallot('cat', ['c-cascadia'], now);
    const tally = tallyVotes(event.gameSelection)!;
    expect(tally.ballotCount).toBe(3);
    expect(tally.results.map((r) => [r.candidateId, r.score, r.rank, r.tied])).toEqual([
      ['c-brass', 2, 1, true],
      ['c-cascadia', 2, 1, true],
      ['c-azul', 1, 3, false],
    ]);
    expect(tally.winnerCandidateIds).toEqual(['c-brass', 'c-cascadia']);
  });

  it('has no winner without votes, and no tally for a fixed pick', () => {
    expect(tallyVotes(voting().gameSelection)!.winnerCandidateIds).toEqual([]);
    expect(tallyVotes(newEvent({ mode: 'fixed' }).gameSelection)).toBeNull();
  });
});
