import type { Candidate, GameEvent, VoteResults } from '@gnm/api-client';
import { useEffect, useState } from 'react';
import { useEventActions, useRemoveCandidate, useVoteResults } from '../../api/events';
import { GamePicker } from '../../components/GamePicker';
import { GameRow } from '../../components/GameRow';
import { formatWhen } from '../../datetime';
import { errorMessage } from '../../errors';

const STATUS_TEXT = {
  not_started: 'Not decided yet',
  voting: 'Voting open',
  voting_closed: 'Voting closed',
  decided: 'Decided',
} as const;

/** How many people the games need to fit: those going once there's a date, else everyone invited. */
function headcount(event: GameEvent): number {
  const going = event.invitees.filter((i) => i.rsvp === 'going').length;
  return event.status === 'scheduled' && going > 0 ? going : event.invitees.length;
}

/** "What are we playing?": the picked games, the shortlist vote, and the host's controls. */
export function GamesPanel({ event, timeZone }: { event: GameEvent; timeZone: string }) {
  const gs = event.gameSelection;
  const isHost = event.viewer.isHost;
  const open = event.status !== 'completed' && event.status !== 'cancelled';
  const resultsVisible =
    gs.mode === 'host_list' &&
    (gs.status === 'voting_closed' ||
      gs.status === 'decided' ||
      (gs.status === 'voting' && gs.liveResults));
  const results = useVoteResults(event.id, resultsVisible);
  const players = headcount(event);

  return (
    <section className="tile stack">
      <div className="tile-head">
        <h2>What are we playing?</h2>
        <span
          className={
            gs.status === 'voting' ? 'chip vote' : gs.status === 'decided' ? 'chip sched' : 'chip'
          }
        >
          {STATUS_TEXT[gs.status]}
        </span>
      </div>
      <div className="row small muted" style={{ gap: 6 }}>
        <span className="chip">{gs.mode === 'fixed' ? 'Host picks' : 'Shortlist vote'}</span>
        {gs.mode === 'host_list' && <span className="chip">Thumbs-up vote</span>}
        {gs.votingDeadline && gs.status === 'voting' && (
          <span className="deadline">
            Voting closes {formatWhen(gs.votingDeadline, null, timeZone)}
          </span>
        )}
      </div>

      {gs.status === 'decided' && gs.selectedGames.length > 0 && (
        <div>
          {gs.selectedGames.map((game, i) => (
            <GameRow
              key={game.id}
              game={game}
              players={players}
              detail={
                gs.selectedGames.length > 1 ? (
                  <span className="small muted">Game {i + 1}</span>
                ) : undefined
              }
            />
          ))}
        </div>
      )}

      {gs.mode === 'fixed' && gs.status === 'not_started' && (
        <p className="muted">
          {isHost ? 'Pick the game for the night below.' : "The host hasn't picked a game yet."}
        </p>
      )}

      {gs.mode === 'host_list' && gs.status !== 'decided' && (
        <Shortlist event={event} players={players} canEdit={isHost && open} />
      )}

      {gs.mode === 'host_list' && gs.status === 'voting' && (
        <p className="small muted">
          {gs.ballotCount} of {event.invitees.length} have voted.{' '}
          {gs.liveResults ? 'Results are live.' : 'Results stay hidden until voting closes.'}
        </p>
      )}

      {resultsVisible && results.data && (
        <Results results={results.data} decided={gs.status === 'decided'} />
      )}
      {results.isError && <p className="hint error">{errorMessage(results.error)}</p>}

      {isHost && open && <HostGameTools event={event} results={results.data} />}
    </section>
  );
}

/** The candidates, with a ballot for invitees while voting is open. */
function Shortlist({
  event,
  players,
  canEdit,
}: {
  event: GameEvent;
  players: number;
  canEdit: boolean;
}) {
  const gs = event.gameSelection;
  const actions = useEventActions(event.id);
  const remove = useRemoveCandidate(event.id);
  const saved = gs.myBallot?.approvedCandidateIds ?? [];
  const savedKey = JSON.stringify([...saved].sort());
  const [picked, setPicked] = useState<Set<string>>(() => new Set(saved));
  useEffect(() => setPicked(new Set(JSON.parse(savedKey) as string[])), [savedKey]);
  const dirty = JSON.stringify([...picked].sort()) !== savedKey || (gs.canVote && !gs.myBallot);
  const editable = canEdit && (gs.status === 'not_started' || gs.status === 'voting');
  const canRemove = gs.status === 'not_started' || gs.candidates.length > 2;

  if (gs.candidates.length === 0) {
    return (
      <p className="muted">
        {canEdit ? 'Add games to the shortlist below.' : 'No games on the shortlist yet.'}
      </p>
    );
  }

  function toggle(c: Candidate) {
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      {gs.canVote && <h3 className="small">Tick every game you'd happily play</h3>}
      <div>
        {gs.candidates.map((c) => (
          <GameRow
            key={c.id}
            game={c.game}
            players={players}
            detail={<span className="small muted">Added by {c.addedBy.displayName}</span>}
            action={
              <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                {gs.canVote && (
                  <button
                    type="button"
                    className="toggle"
                    aria-pressed={picked.has(c.id)}
                    onClick={() => toggle(c)}
                  >
                    {picked.has(c.id) ? '✓ ' : ''}I'd play this
                  </button>
                )}
                {editable && canRemove && (
                  <button
                    type="button"
                    className="btn sm alt"
                    disabled={remove.isPending}
                    aria-label={`Remove ${c.game.name} from the shortlist`}
                    onClick={() => {
                      const votes = gs.status === 'voting' ? ' Votes for it will be dropped.' : '';
                      if (window.confirm(`Remove ${c.game.name}?${votes}`)) remove.mutate(c.id);
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            }
          />
        ))}
      </div>
      {gs.canVote && (
        <div className="row between">
          <span className="small muted">
            {gs.myBallot
              ? 'You can change your vote until voting closes.'
              : "You haven't voted yet."}
          </span>
          <button
            type="button"
            className="btn blue"
            disabled={!dirty || actions.vote.isPending}
            onClick={() => actions.vote.mutate([...picked])}
          >
            {actions.vote.isPending ? 'Saving…' : gs.myBallot ? 'Update my vote' : 'Save my vote'}
          </button>
        </div>
      )}
      {(actions.vote.isError || remove.isError) && (
        <p className="hint error">{errorMessage(actions.vote.error ?? remove.error)}</p>
      )}
    </div>
  );
}

function Results({ results, decided }: { results: VoteResults; decided: boolean }) {
  if (results.ballotCount === 0) return <p className="muted">Nobody voted.</p>;
  const top = results.results[0]?.score ?? 1;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <h3 className="small">
        {decided ? 'How the vote went' : 'Results'} · {results.ballotCount} of {results.voterCount}{' '}
        voted
      </h3>
      <ol className="results">
        {results.results.map((r) => (
          <li
            key={r.candidateId}
            className={results.winnerCandidateIds.includes(r.candidateId) ? 'win' : undefined}
          >
            <span className="rank">{r.rank}</span>
            <span className="name">
              {r.game.name}
              {r.tied &&
                results.winnerCandidateIds.includes(r.candidateId) &&
                results.winnerCandidateIds.length > 1 && <span className="chip">Tie</span>}
            </span>
            <span className="bar" aria-hidden="true">
              <i style={{ width: `${top ? (r.score / top) * 100 : 0}%` }} />
            </span>
            <span className="mono">{r.score}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function HostGameTools({ event, results }: { event: GameEvent; results: VoteResults | undefined }) {
  const gs = event.gameSelection;
  const actions = useEventActions(event.id);
  const error =
    actions.addCandidate.error ??
    actions.openVoting.error ??
    actions.closeVoting.error ??
    actions.selectGames.error;
  const selectedIds = gs.selectedGames.map((g) => g.id);

  return (
    <div className="host-tools stack" style={{ gap: 12 }}>
      <div className="row between">
        <h3 className="small">Host tools</h3>
        <span className="chip">Host only</span>
      </div>

      {gs.mode === 'fixed' && (
        <>
          {gs.selectedGames.length > 0 && (
            <div className="row" style={{ gap: 6 }}>
              {gs.selectedGames.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="btn sm alt"
                  disabled={gs.selectedGames.length === 1 || actions.selectGames.isPending}
                  title={
                    gs.selectedGames.length === 1
                      ? 'Pick another game before removing this one'
                      : undefined
                  }
                  onClick={() =>
                    actions.selectGames.mutate(selectedIds.filter((id) => id !== g.id))
                  }
                >
                  Remove {g.name}
                </button>
              ))}
            </div>
          )}
          <GamePicker
            label={gs.selectedGames.length > 0 ? 'Add another game for the night' : 'Pick the game'}
            excludeIds={selectedIds}
            disabled={actions.selectGames.isPending || selectedIds.length >= 10}
            onPick={(game) => actions.selectGames.mutate([...selectedIds, game.id])}
          />
        </>
      )}

      {gs.mode === 'host_list' && (gs.status === 'not_started' || gs.status === 'voting') && (
        <GamePicker
          label="Add a game to the shortlist"
          excludeIds={gs.candidates.map((c) => c.game.id)}
          disabled={actions.addCandidate.isPending || gs.candidates.length >= 20}
          onPick={(game) => actions.addCandidate.mutate(game.id)}
        />
      )}

      {gs.mode === 'host_list' && gs.status === 'not_started' && (
        <div className="row">
          <button
            type="button"
            className="btn sm blue"
            disabled={
              event.status === 'draft' || gs.candidates.length < 2 || actions.openVoting.isPending
            }
            onClick={() => actions.openVoting.mutate(undefined)}
          >
            Open voting
          </button>
          <span className="small muted">
            {event.status === 'draft'
              ? 'Voting opens when you send the game night to the group.'
              : gs.candidates.length < 2
                ? 'Add at least 2 games to vote on.'
                : 'Everyone invited can then vote.'}
          </span>
        </div>
      )}

      {gs.mode === 'host_list' && gs.status === 'voting' && (
        <div className="row">
          <button
            type="button"
            className="btn sm"
            disabled={actions.closeVoting.isPending}
            onClick={() => {
              if (
                window.confirm('Close voting? Nobody can vote or change their vote afterwards.')
              ) {
                actions.closeVoting.mutate(undefined);
              }
            }}
          >
            Close voting
          </button>
          <span className="small muted">Then you'll confirm the game(s).</span>
        </div>
      )}

      {gs.mode === 'host_list' &&
        (gs.status === 'voting_closed' || gs.status === 'decided') &&
        results && (
          <ConfirmGames
            key={selectedIds.join()}
            event={event}
            results={results}
            initial={gs.status === 'decided' ? selectedIds : null}
          />
        )}

      {error && <p className="hint error">{errorMessage(error)}</p>}
    </div>
  );
}

/** Pick the winner(s) to play: the vote's top games are preselected; the host may override. */
function ConfirmGames({
  event,
  results,
  initial,
}: {
  event: GameEvent;
  results: VoteResults;
  initial: string[] | null;
}) {
  const actions = useEventActions(event.id);
  const gs = event.gameSelection;
  const gameOf = new Map(gs.candidates.map((c) => [c.id, c.game.id]));
  const winners = results.winnerCandidateIds.map((id) => gameOf.get(id)!).filter(Boolean);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initial ?? winners));
  // Show games in result order so the chosen order follows the vote.
  const ordered = results.results.map((r) => r.game);
  const tie = results.winnerCandidateIds.length > 1;

  function toggle(id: string) {
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="small">
        {initial
          ? 'Change the games for the night:'
          : tie
            ? "It's a tie. Pick the game(s) to play:"
            : 'Confirm the game(s) to play. The winner is ticked; add more for a longer night.'}
      </p>
      <div className="check-list">
        {ordered.map((game) => (
          <label key={game.id} className="check">
            <input type="checkbox" checked={picked.has(game.id)} onChange={() => toggle(game.id)} />
            {game.name}
          </label>
        ))}
      </div>
      <div>
        <button
          type="button"
          className="btn sm green"
          disabled={picked.size === 0 || actions.selectGames.isPending}
          onClick={() =>
            actions.selectGames.mutate(ordered.map((g) => g.id).filter((id) => picked.has(id)))
          }
        >
          {initial ? 'Save games' : 'Confirm games'}
        </button>
      </div>
    </div>
  );
}
