import type { EventSummary, User } from '@gnm/api-client';
import { useState } from 'react';
import { Link } from 'react-router';
import { useGroupEvents } from '../../api/events';
import { CalendarTile } from '../../components/CalendarTile';
import { StatusChip } from '../../components/StatusChip';
import { formatWhen } from '../../datetime';
import { errorMessage } from '../../errors';

function subtitle(e: EventSummary, me: User): string {
  const host = e.host.id === me.id ? 'Hosted by you' : `Hosted by ${e.host.displayName}`;
  if (e.status === 'draft') return `${host} · only you can see it`;
  if (e.status === 'date_polling') {
    return `${host} · ${e.respondedCount} of ${e.inviteeCount} have marked dates`;
  }
  if (e.startsAt) return `${host} · ${formatWhen(e.startsAt, e.endsAt, me.timeZone)}`;
  return host;
}

export function EventsPanel({ groupId, me }: { groupId: string; me: User }) {
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const events = useGroupEvents(groupId, scope);

  return (
    <section className="tile stack">
      <div className="tile-head">
        <h2>Game nights</h2>
        <div className="seg" role="group" aria-label="Which game nights">
          {(['upcoming', 'past'] as const).map((s) => (
            <button key={s} aria-pressed={scope === s} onClick={() => setScope(s)}>
              {s === 'upcoming' ? 'Upcoming' : 'Past'}
            </button>
          ))}
        </div>
      </div>
      {events.isPending && <p className="muted">Loading…</p>}
      {events.isError && <p className="hint error">{errorMessage(events.error)}</p>}
      {events.data?.length === 0 && (
        <p className="muted">
          {scope === 'upcoming' ? 'Nothing planned yet.' : 'No past game nights yet.'}
        </p>
      )}
      <div>
        {events.data?.map((e) => (
          <div key={e.id} className="event-row">
            <CalendarTile startsAt={e.startsAt} timeZone={me.timeZone} />
            <div className="body">
              <Link className="title" to={`/events/${e.id}`}>
                {e.title}
              </Link>
              <div className="small muted">{subtitle(e, me)}</div>
              <div className="row" style={{ marginTop: 6, gap: 6 }}>
                <StatusChip status={e.status} />
                {e.gameSelectionStatus === 'voting' && (
                  <span className="chip vote">Voting open</span>
                )}
                {e.selectedGameNames.length > 0 && (
                  <span className="chip">{e.selectedGameNames.join(' + ')}</span>
                )}
                {e.status === 'scheduled' && e.myRsvp && e.myRsvp !== 'pending' && (
                  <span className="chip">You: {e.myRsvp}</span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
