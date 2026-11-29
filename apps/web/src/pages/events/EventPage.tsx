import type { GameEvent, Rsvp, User } from '@gnm/api-client';
import { Link, useParams } from 'react-router';
import { useEvent, useEventActions } from '../../api/events';
import { Avatar } from '../../components/Avatar';
import { StatusChip } from '../../components/StatusChip';
import { formatWhen } from '../../datetime';
import { errorMessage } from '../../errors';
import { DatePoll } from './DatePoll';
import { GamesPanel } from './GamesPanel';
import { ConfirmDatePanel, HostToolsPanel } from './HostPanels';

const RSVP_LABEL: Record<Rsvp, string> = {
  pending: 'No reply',
  going: 'Going',
  maybe: 'Maybe',
  declined: "Can't",
};

export function EventPage({ user }: { user: User }) {
  const { eventId = '' } = useParams();
  const query = useEvent(eventId);

  if (query.isPending) return <p className="muted">Loading the game night…</p>;
  if (query.isError) {
    return (
      <div className="stack">
        <p className="hint error">{errorMessage(query.error)}</p>
        <Link to="/">Back home</Link>
      </div>
    );
  }

  const { event, etag } = query.data;
  const tz = user.timeZone;
  const hostText = event.viewer.isHost ? 'Hosted by you' : `Hosted by ${event.host.displayName}`;
  const showPoll =
    event.status === 'date_polling' || (event.status === 'draft' && event.dateOptions.length > 1);

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="screen-head">
        <div className="stack">
          <Link to={`/groups/${event.groupId}`} className="small muted">
            ← {event.groupName}
          </Link>
          <span className="label">
            {event.groupName} · {hostText}
          </span>
          <h1>{event.title}</h1>
          <div className="row small muted" style={{ gap: 14 }}>
            {event.startsAt && (
              <b className="ink">{formatWhen(event.startsAt, event.endsAt, tz)}</b>
            )}
            {event.location && <span>{event.location}</span>}
            <span>{event.invitees.length} invited</span>
            <StatusChip status={event.status} />
          </div>
          {tz !== event.timeZone && (
            <p className="small muted">
              Times are shown in your time zone ({tz}). The event is set in {event.timeZone}.
            </p>
          )}
        </div>
        {event.viewer.canCancel && <CancelButton event={event} />}
      </div>

      <div className="grid-2">
        <div className="stack" style={{ gap: 24 }}>
          {event.description && (
            <section className="tile">
              <p className="pre-wrap">{event.description}</p>
            </section>
          )}
          {showPoll && <DatePoll event={event} me={user} />}
          {event.status === 'date_polling' && event.viewer.isHost && (
            <ConfirmDatePanel event={event} me={user} />
          )}
          {event.status === 'draft' && event.dateOptions.length === 1 && (
            <section className="tile">
              <p>
                Proposed date:{' '}
                {formatWhen(event.dateOptions[0]!.startsAt, event.dateOptions[0]!.endsAt, tz)}
              </p>
            </section>
          )}
          {event.status === 'scheduled' && event.viewer.isInvitee && <RsvpPanel event={event} />}
          <GamesPanel event={event} timeZone={tz} />
          {event.status === 'cancelled' && (
            <section className="tile notice">
              <p>This game night was cancelled.</p>
            </section>
          )}
          {event.status === 'completed' && (
            <section className="tile notice">
              <p>This game night has been played. Logging plays arrives soon.</p>
            </section>
          )}
        </div>
        <div className="stack" style={{ gap: 24 }}>
          {event.viewer.isHost && <HostToolsPanel event={event} etag={etag} me={user} />}
          <ResponsesPanel event={event} />
        </div>
      </div>
    </div>
  );
}

function CancelButton({ event }: { event: GameEvent }) {
  const { cancel } = useEventActions(event.id);
  return (
    <div className="stack" style={{ gap: 4, alignItems: 'flex-end' }}>
      <button
        className="btn alt danger"
        disabled={cancel.isPending}
        onClick={() => {
          if (window.confirm(`Cancel ${event.title}? Everyone invited will see it as cancelled.`)) {
            cancel.mutate(undefined);
          }
        }}
      >
        Cancel night
      </button>
      {cancel.isError && <p className="hint error">{errorMessage(cancel.error)}</p>}
    </div>
  );
}

function RsvpPanel({ event }: { event: GameEvent }) {
  const { setRsvp } = useEventActions(event.id);
  const started = event.startsAt !== null && Date.parse(event.startsAt) <= Date.now();
  const current = event.viewer.rsvp;
  return (
    <section className="tile stack">
      <h2>Are you coming?</h2>
      <div className="seg" role="group" aria-label="RSVP">
        {(['going', 'maybe', 'declined'] as const).map((value) => (
          <button
            key={value}
            aria-pressed={current === value}
            disabled={setRsvp.isPending || started}
            onClick={() => setRsvp.mutate(value)}
          >
            {RSVP_LABEL[value]}
          </button>
        ))}
      </div>
      <p className="small muted">
        {started
          ? 'This game night has started, so RSVPs are closed.'
          : 'You can change this until the night starts.'}
      </p>
      {setRsvp.isError && <p className="hint error">{errorMessage(setRsvp.error)}</p>}
    </section>
  );
}

function ResponsesPanel({ event }: { event: GameEvent }) {
  const polling = event.status === 'date_polling';
  const counts = event.invitees.reduce<Record<Rsvp, number>>(
    (acc, i) => ({ ...acc, [i.rsvp]: acc[i.rsvp] + 1 }),
    { pending: 0, going: 0, maybe: 0, declined: 0 },
  );
  return (
    <section className="tile stack">
      <div className="tile-head">
        <h2>{polling ? 'Responses' : "Who's coming"}</h2>
        <span className="chip">
          {polling
            ? `${event.respondedCount} / ${event.invitees.length} marked dates`
            : event.status === 'scheduled' || event.status === 'completed'
              ? `${counts.going} going`
              : `${event.invitees.length} invited`}
        </span>
      </div>
      <ul className="member-list">
        {event.invitees.map((i) => (
          <li key={i.user.id}>
            <div className="row between">
              <span className="who">
                <Avatar user={i.user} small />
                {i.user.displayName}
                {i.user.id === event.host.id && <span className="muted small">(host)</span>}
              </span>
              {polling ? (
                <span className={i.answeredAllDates ? 'chip sched' : 'chip'}>
                  {i.answeredAllDates ? 'Answered' : 'Waiting'}
                </span>
              ) : (
                event.status !== 'draft' && (
                  <span className={`chip rsvp-${i.rsvp}`}>{RSVP_LABEL[i.rsvp]}</span>
                )
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
