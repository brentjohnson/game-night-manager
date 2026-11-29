import type { GameEvent } from '@gnm/api-client';
import { Link } from 'react-router';
import { useGroupPlays } from '../../api/plays';
import { PlayList } from '../../components/PlayList';
import { errorMessage } from '../../errors';

/** Recent plays on the group page. */
export function GroupPlaysPanel({ groupId, timeZone }: { groupId: string; timeZone: string }) {
  const plays = useGroupPlays(groupId);
  return (
    <section className="tile stack">
      <div className="tile-head">
        <h2>Plays</h2>
        <Link className="btn sm alt" to={`/groups/${groupId}/plays/new`}>
          Log a play
        </Link>
      </div>
      {plays.isPending && <p className="muted">Loading…</p>}
      {plays.isError && <p className="hint error">{errorMessage(plays.error)}</p>}
      {plays.data?.length === 0 && <p className="muted">No plays logged yet.</p>}
      {plays.data && <PlayList plays={plays.data} timeZone={timeZone} />}
    </section>
  );
}

/** A night can take plays once it has started (feature doc §4.5.2). */
export function canLogPlays(event: GameEvent, now = Date.now()): boolean {
  if (event.status === 'completed') return true;
  return event.status === 'scheduled' && !!event.startsAt && Date.parse(event.startsAt) <= now;
}

/** What was played at this game night. */
export function EventPlaysPanel({ event, timeZone }: { event: GameEvent; timeZone: string }) {
  const plays = useGroupPlays(event.groupId, event.id);
  return (
    <section className="tile stack">
      <div className="tile-head">
        <h2>Plays</h2>
        <Link
          className="btn sm"
          to={`/groups/${event.groupId}/plays/new?eventId=${encodeURIComponent(event.id)}`}
        >
          Log a play
        </Link>
      </div>
      {event.status === 'scheduled' && (
        <p className="small muted">Logging the first play marks this game night as played.</p>
      )}
      {plays.isPending && <p className="muted">Loading…</p>}
      {plays.isError && <p className="hint error">{errorMessage(plays.error)}</p>}
      {plays.data?.length === 0 && <p className="muted">Nothing logged for this night yet.</p>}
      {plays.data && <PlayList plays={plays.data} timeZone={timeZone} showEvent={false} />}
    </section>
  );
}
