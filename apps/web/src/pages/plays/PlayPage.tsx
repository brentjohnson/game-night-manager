import type { Play, User } from '@gnm/api-client';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useDeletePlay, usePlay, useUpdatePlay } from '../../api/plays';
import { GameRow } from '../../components/GameRow';
import { winnersText } from '../../components/PlayList';
import { formatWhen } from '../../datetime';
import { errorMessage } from '../../errors';
import { PlayForm, rowsFromPlay } from './PlayForm';

export function PlayPage({ user }: { user: User }) {
  const { playId = '' } = useParams();
  const query = usePlay(playId);
  const [editing, setEditing] = useState(false);

  if (query.isPending) return <p className="muted">Loading the play…</p>;
  if (query.isError) {
    return (
      <div className="stack">
        <p className="hint error">{errorMessage(query.error)}</p>
        <Link to="/">Back home</Link>
      </div>
    );
  }
  const { play, etag } = query.data;
  const back = play.event ? `/events/${play.event.id}` : `/groups/${play.groupId}`;

  return (
    <div className="stack" style={{ gap: 24, maxWidth: 720 }}>
      <div className="screen-head">
        <div className="stack">
          <Link to={back} className="small muted">
            ← {play.event ? play.event.title : 'Group'}
          </Link>
          <span className="label">Play · {formatWhen(play.playedAt, null, user.timeZone)}</span>
          <h1>{play.game.name}</h1>
          <p className="muted">🏆 {winnersText(play)}</p>
        </div>
        {play.canEdit && !editing && <PlayActions play={play} onEdit={() => setEditing(true)} />}
      </div>
      {editing ? (
        <EditPlay play={play} etag={etag} user={user} onDone={() => setEditing(false)} />
      ) : (
        <PlayDetails play={play} />
      )}
    </div>
  );
}

function PlayDetails({ play }: { play: Play }) {
  const hasScores = play.participants.some((p) => p.score !== null);
  const hasPlaces = play.participants.some((p) => p.position !== null);
  return (
    <>
      <section className="tile stack">
        <GameRow
          game={play.game}
          detail={play.durationMinutes ? `Took ${play.durationMinutes} min` : undefined}
        />
        <table className="score-sheet">
          <thead>
            <tr>
              <th scope="col">Player</th>
              {hasScores && <th scope="col">Score</th>}
              {hasPlaces && <th scope="col">Place</th>}
              <th scope="col">
                <span className="sr-only">Winner</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {play.participants.map((p, i) => (
              <tr key={i} className={p.isWinner ? 'winner' : undefined}>
                <th scope="row">
                  {p.name}
                  {p.guestName && <span className="small muted"> · guest</span>}
                </th>
                {hasScores && <td>{p.score ?? '–'}</td>}
                {hasPlaces && <td>{p.position ?? '–'}</td>}
                <td>{p.isWinner ? '🏆 Won' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {play.notes && (
        <section className="tile">
          <p className="pre-wrap">{play.notes}</p>
        </section>
      )}
      <p className="small muted">Logged by {play.recordedBy?.displayName ?? 'a former member'}</p>
    </>
  );
}

function PlayActions({ play, onEdit }: { play: Play; onEdit: () => void }) {
  const remove = useDeletePlay(play);
  const navigate = useNavigate();
  return (
    <div className="stack" style={{ gap: 4, alignItems: 'flex-end' }}>
      <div className="row">
        <button className="btn alt" onClick={onEdit}>
          Edit
        </button>
        <button
          className="btn alt danger"
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(`Delete this play of ${play.game.name}?`)) {
              remove.mutate(undefined, {
                onSuccess: () =>
                  navigate(play.event ? `/events/${play.event.id}` : `/groups/${play.groupId}`, {
                    replace: true,
                  }),
              });
            }
          }}
        >
          Delete
        </button>
      </div>
      {remove.isError && <p className="hint error">{errorMessage(remove.error)}</p>}
    </div>
  );
}

function EditPlay({
  play,
  etag,
  user,
  onDone,
}: {
  play: Play;
  etag: string | null;
  user: User;
  onDone: () => void;
}) {
  const update = useUpdatePlay(play.id);
  return (
    <PlayForm
      groupId={play.groupId}
      timeZone={user.timeZone}
      initialGame={play.game}
      initialPlayedAt={play.playedAt}
      initialDuration={play.durationMinutes}
      initialNotes={play.notes}
      initialRows={rowsFromPlay(play)}
      submitLabel="Save changes"
      pending={update.isPending}
      error={update.isError ? errorMessage(update.error) : null}
      onSubmit={(body) => update.mutate({ body, etag }, { onSuccess: onDone })}
      onCancel={onDone}
    />
  );
}
