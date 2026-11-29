import type { Game, Play, PlayParticipantInput, PublicUser } from '@gnm/api-client';
import { useId, useState, type FormEvent } from 'react';
import { useMembers } from '../../api/groups';
import { GamePicker } from '../../components/GamePicker';
import { GameRow } from '../../components/GameRow';
import { isoToZonedInput, zonedInputToIso } from '../../datetime';

/** One row of the score sheet. Exactly one of `userId` / `guestName` is set. */
export interface PlayerRow {
  userId: string | null;
  guestName: string | null;
  name: string;
  score: string;
  position: string;
  isWinner: boolean;
}

export interface PlayFormValues {
  gameId: string;
  playedAt: string;
  durationMinutes: number | null;
  notes: string | null;
  participants: PlayParticipantInput[];
}

const toNumber = (value: string) => (value.trim() === '' ? null : Number(value));

export function rowsFromPlay(play: Play): PlayerRow[] {
  return play.participants.map((p) => ({
    userId: p.user?.id ?? null,
    guestName: p.guestName,
    name: p.name,
    score: p.score === null ? '' : String(p.score),
    position: p.position === null ? '' : String(p.position),
    isWinner: p.isWinner,
  }));
}

export const memberRow = (user: PublicUser): PlayerRow => ({
  userId: user.id,
  guestName: null,
  name: user.displayName,
  score: '',
  position: '',
  isWinner: false,
});

export function toParticipants(rows: readonly PlayerRow[]): PlayParticipantInput[] {
  return rows.map((r) => ({
    ...(r.userId ? { userId: r.userId } : { guestName: r.guestName! }),
    score: toNumber(r.score),
    position: toNumber(r.position),
    isWinner: r.isWinner,
  }));
}

/**
 * The play form, for logging and editing: game, when, who played and how it went. Winners
 * are ticked by hand, since ties and "nobody won" both happen.
 */
export function PlayForm({
  groupId,
  timeZone,
  initialGame = null,
  initialPlayedAt,
  initialDuration = null,
  initialNotes = null,
  initialRows = [],
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  groupId: string;
  timeZone: string;
  initialGame?: Game | null;
  initialPlayedAt: string;
  initialDuration?: number | null;
  initialNotes?: string | null;
  initialRows?: PlayerRow[];
  submitLabel: string;
  pending: boolean;
  error?: string | null;
  onSubmit: (values: PlayFormValues) => void;
  onCancel?: () => void;
}) {
  const ids = useId();
  const members = useMembers(groupId);
  const [game, setGame] = useState<Game | null>(initialGame);
  const [playedAt, setPlayedAt] = useState(isoToZonedInput(initialPlayedAt, timeZone));
  const [duration, setDuration] = useState(initialDuration === null ? '' : String(initialDuration));
  const [notes, setNotes] = useState(initialNotes ?? '');
  const [rows, setRows] = useState<PlayerRow[]>(initialRows);
  const [guest, setGuest] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const playing = new Set(rows.flatMap((r) => r.userId ?? []));
  const update = (index: number, change: Partial<PlayerRow>) =>
    setRows((list) => list.map((r, i) => (i === index ? { ...r, ...change } : r)));

  function toggleMember(user: PublicUser) {
    setRows((list) =>
      playing.has(user.id) ? list.filter((r) => r.userId !== user.id) : [...list, memberRow(user)],
    );
  }

  function addGuest() {
    const name = guest.trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (rows.some((r) => r.guestName?.toLowerCase() === name.toLowerCase())) {
      setProblem(`${name} is already on the list.`);
      return;
    }
    setRows((list) => [
      ...list,
      { userId: null, guestName: name, name, score: '', position: '', isWinner: false },
    ]);
    setGuest('');
    setProblem(null);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!game) return setProblem('Pick the game you played.');
    if (rows.length === 0) return setProblem('Add at least one player.');
    if (!playedAt) return setProblem('Say when you played.');
    setProblem(null);
    onSubmit({
      gameId: game.id,
      playedAt: zonedInputToIso(playedAt, timeZone),
      durationMinutes: toNumber(duration),
      notes: notes.trim() || null,
      participants: toParticipants(rows),
    });
  }

  return (
    <form className="stack" style={{ gap: 20 }} onSubmit={submit} noValidate>
      <section className="tile stack">
        <h2>Game</h2>
        {game ? (
          <GameRow
            game={game}
            action={
              <button type="button" className="link-btn" onClick={() => setGame(null)}>
                Change
              </button>
            }
          />
        ) : (
          <GamePicker label="What did you play?" onPick={setGame} />
        )}
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div className="field">
            <label htmlFor={`${ids}-when`}>When</label>
            <input
              id={`${ids}-when`}
              type="datetime-local"
              value={playedAt}
              onChange={(e) => setPlayedAt(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${ids}-duration`}>Minutes (optional)</label>
            <input
              id={`${ids}-duration`}
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              style={{ width: 120 }}
            />
          </div>
        </div>
      </section>

      <section className="tile stack">
        <h2>Who played?</h2>
        {members.isPending && <p className="small muted">Loading members…</p>}
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Members">
          {members.data?.map(({ user }) => (
            <button
              key={user.id}
              type="button"
              className="chip toggle"
              aria-pressed={playing.has(user.id)}
              onClick={() => toggleMember(user)}
            >
              {user.displayName}
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor={`${ids}-guest`}>Add a guest</label>
            <input
              id={`${ids}-guest`}
              value={guest}
              maxLength={50}
              placeholder="Name"
              onChange={(e) => setGuest(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addGuest();
                }
              }}
            />
          </div>
          <button type="button" className="btn sm alt" onClick={addGuest}>
            Add
          </button>
        </div>

        {rows.length > 0 && (
          <table className="score-sheet">
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Score</th>
                <th scope="col">Place</th>
                <th scope="col">Won</th>
                <th scope="col">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.userId ?? `guest-${row.guestName}`}>
                  <th scope="row">
                    {row.name}
                    {row.guestName && <span className="small muted"> · guest</span>}
                  </th>
                  <td>
                    <input
                      type="number"
                      step="any"
                      aria-label={`Score for ${row.name}`}
                      value={row.score}
                      onChange={(e) => update(i, { score: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      aria-label={`Place for ${row.name}`}
                      value={row.position}
                      onChange={(e) => update(i, { position: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${row.name} won`}
                      checked={row.isWinner}
                      onChange={(e) => update(i, { isWinner: e.target.checked })}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="link-btn"
                      aria-label={`Remove ${row.name}`}
                      onClick={() => setRows((list) => list.filter((_, j) => j !== i))}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="tile stack">
        <div className="field">
          <label htmlFor={`${ids}-notes`}>Notes (optional)</label>
          <textarea
            id={`${ids}-notes`}
            rows={3}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </section>

      {(problem ?? error) && <p className="hint error">{problem ?? error}</p>}
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>
          {submitLabel}
        </button>
        {onCancel && (
          <button className="btn alt" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
