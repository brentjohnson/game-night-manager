import type {
  Dashboard,
  DashboardEvent,
  DashboardItem,
  DashboardPlay,
  MyGroupInvite,
  User,
} from '@gnm/api-client';
import { Link, useNavigate } from 'react-router';
import { useEventActions } from '../api/events';
import { useRespondToInvite } from '../api/groups';
import { useDashboard } from '../api/notifications';
import { CalendarTile } from '../components/CalendarTile';
import { RoleChip } from '../components/RoleChip';
import { StatusChip } from '../components/StatusChip';
import { GameBox } from '../components/GameRow';
import { formatDay, formatWhen } from '../datetime';
import { errorMessage } from '../errors';

function greeting(hour: number): string {
  if (hour < 12) return 'Morning';
  if (hour < 18) return 'Afternoon';
  return 'Evening';
}

export function Home({ user }: { user: User }) {
  const dashboard = useDashboard();
  const now = new Date();
  const today = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="screen-head">
        <div className="stack">
          <span className="label">{today}</span>
          <h1>
            {greeting(now.getHours())}, {user.displayName.split(' ')[0]}
          </h1>
        </div>
        <div className="row">
          <Link className="btn alt" to="/join">
            Join with a code
          </Link>
          <Link className="btn alt" to="/groups/new">
            New group
          </Link>
        </div>
      </div>
      {dashboard.isPending && <p className="muted">Loading…</p>}
      {dashboard.isError && <p className="hint error">{errorMessage(dashboard.error)}</p>}
      {dashboard.data && (
        <div className="grid-2">
          <div className="stack" style={{ gap: 24 }}>
            <YourTurn items={dashboard.data.needsResponse} timeZone={user.timeZone} />
            <Upcoming events={dashboard.data.upcoming} timeZone={user.timeZone} />
          </div>
          <div className="stack" style={{ gap: 24 }}>
            <MyGroups groups={dashboard.data.groups} timeZone={user.timeZone} />
            <RecentResults plays={dashboard.data.recentPlays} timeZone={user.timeZone} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Things waiting on the user: invites, dates to mark, votes, RSVPs (feature doc §4.7). */
function YourTurn({ items, timeZone }: { items: DashboardItem[]; timeZone: string }) {
  const count = items.length;
  return (
    <section className="tile stack" aria-labelledby="turn-h">
      <div className="tile-head">
        <h2 id="turn-h">Your turn</h2>
        {count > 0 && (
          <span className="chip">
            {count} {count === 1 ? 'thing needs' : 'things need'} you
          </span>
        )}
      </div>
      {count === 0 && <p className="muted">Nothing needs you right now.</p>}
      <div className="turn-list">
        {items.map((item) =>
          item.invite ? (
            <InviteTurn key={`invite-${item.invite.id}`} invite={item.invite} />
          ) : (
            <EventTurn
              key={`${item.kind}-${item.event!.id}`}
              item={item}
              event={item.event!}
              timeZone={timeZone}
            />
          ),
        )}
      </div>
    </section>
  );
}

function InviteTurn({ invite }: { invite: MyGroupInvite }) {
  const respond = useRespondToInvite();
  const navigate = useNavigate();
  const players =
    invite.group.memberCount === 1 ? '1 player' : `${invite.group.memberCount} players`;
  return (
    <div className="turn">
      <div className="stack" style={{ gap: 2, minWidth: 0 }}>
        <h3>
          {invite.invitedBy.displayName} invited you to <em>{invite.group.name}</em>
        </h3>
        <p className="small muted">
          Group invite · {players}
          {invite.group.description && ` · ${invite.group.description}`}
        </p>
        {respond.isError && <p className="hint error">{errorMessage(respond.error)}</p>}
      </div>
      <div className="actions">
        <button
          className="btn sm green"
          disabled={respond.isPending}
          onClick={() =>
            respond.mutate(
              { inviteId: invite.id, accept: true },
              { onSuccess: () => navigate(`/groups/${invite.group.id}`) },
            )
          }
        >
          Accept
        </button>
        <button
          className="btn sm alt"
          disabled={respond.isPending}
          onClick={() => respond.mutate({ inviteId: invite.id, accept: false })}
        >
          Decline
        </button>
      </div>
    </div>
  );
}

function EventTurn({
  item,
  event,
  timeZone,
}: {
  item: DashboardItem;
  event: DashboardEvent;
  timeZone: string;
}) {
  const deadline = item.deadline && (
    <span className="deadline"> · Closes {formatWhen(item.deadline, null, timeZone)}</span>
  );
  const link = `/events/${event.id}`;
  if (item.kind === 'mark_dates') {
    return (
      <div className="turn">
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <h3>
            Which dates work for <em>{event.title}</em>?
          </h3>
          <p className="small muted">
            {event.groupName} · {event.dateOptionCount} dates proposed{deadline}
          </p>
        </div>
        <div className="actions">
          <Link className="btn sm" to={link}>
            Mark dates
          </Link>
        </div>
      </div>
    );
  }
  if (item.kind === 'vote') {
    return (
      <div className="turn">
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <h3>
            Vote on the game for <em>{event.title}</em>
          </h3>
          <p className="small muted">
            {event.groupName} · {event.candidateCount} games, thumbs-up vote{deadline}
          </p>
        </div>
        <div className="actions">
          <Link className="btn sm blue" to={link}>
            Vote
          </Link>
        </div>
      </div>
    );
  }
  return <RsvpTurn event={event} timeZone={timeZone} />;
}

/** RSVP right from the dashboard. */
function RsvpTurn({ event, timeZone }: { event: DashboardEvent; timeZone: string }) {
  const { setRsvp } = useEventActions(event.id);
  return (
    <div className="turn">
      <div className="stack" style={{ gap: 2, minWidth: 0 }}>
        <h3>
          Are you in for <Link to={`/events/${event.id}`}>{event.title}</Link>?
        </h3>
        <p className="small muted">
          {event.groupName}
          {event.startsAt && ` · ${formatWhen(event.startsAt, event.endsAt, timeZone)}`}
          {event.selectedGameNames.length > 0 && ` · ${event.selectedGameNames.join(' + ')}`}
        </p>
        {setRsvp.isError && <p className="hint error">{errorMessage(setRsvp.error)}</p>}
      </div>
      <div className="actions">
        <div className="seg" role="group" aria-label={`RSVP for ${event.title}`}>
          {(
            [
              ['going', 'Going'],
              ['maybe', 'Maybe'],
              ['declined', "Can't"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              aria-pressed={false}
              disabled={setRsvp.isPending}
              onClick={() => setRsvp.mutate(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const RSVP_TEXT = { going: "You're going", maybe: 'You might go', declined: "You can't make it" };

function Upcoming({ events, timeZone }: { events: DashboardEvent[]; timeZone: string }) {
  return (
    <section className="tile stack" aria-labelledby="up-h">
      <div className="tile-head">
        <h2 id="up-h">Upcoming</h2>
        <span className="small muted">Across all your groups</span>
      </div>
      {events.length === 0 && <p className="muted">No game nights planned yet.</p>}
      <div>
        {events.map((e) => (
          <div key={e.id} className="event-row">
            <CalendarTile startsAt={e.startsAt} timeZone={timeZone} />
            <div className="body">
              <Link className="title" to={`/events/${e.id}`}>
                {e.title}
              </Link>
              <div className="small muted">
                {e.groupName}
                {e.startsAt && ` · ${formatWhen(e.startsAt, e.endsAt, timeZone)}`}
                {e.location && ` · ${e.location}`}
                {e.isHost ? " · You're hosting" : ` · Hosted by ${e.host.displayName}`}
              </div>
              <div className="row" style={{ marginTop: 6, gap: 6 }}>
                <StatusChip status={e.status} />
                {e.gameSelectionStatus === 'voting' && (
                  <span className="chip vote">Voting open</span>
                )}
                {e.selectedGameNames.length > 0 && (
                  <span className="chip">{e.selectedGameNames.join(' + ')}</span>
                )}
                {e.status === 'scheduled' && e.myRsvp !== 'pending' && (
                  <span className="chip">{RSVP_TEXT[e.myRsvp]}</span>
                )}
                {e.status === 'scheduled' && e.myRsvp === 'pending' && (
                  <span className="chip warn">RSVP needed</span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function MyGroups({ groups, timeZone }: { groups: Dashboard['groups']; timeZone: string }) {
  return (
    <section aria-labelledby="groups-h" className="stack">
      <h2 id="groups-h">My groups</h2>
      {groups.length === 0 && (
        <div className="tile stack">
          <p className="muted">You're not in any groups yet.</p>
          <div className="row">
            <Link className="btn sm" to="/groups/new">
              Create one
            </Link>
            <Link className="btn sm alt" to="/join">
              Join with a code
            </Link>
          </div>
        </div>
      )}
      {groups.map(({ group, nextEvent }) => (
        <Link key={group.id} className="tile group-card" to={`/groups/${group.id}`}>
          <div className="row between">
            <h3>{group.name}</h3>
            <RoleChip role={group.myRole} />
          </div>
          <p className="small muted">
            {group.memberCount === 1 ? 'Just you so far' : `${group.memberCount} players`}
            {' · '}
            {nextEvent
              ? `Next: ${nextEvent.title}${nextEvent.startsAt ? `, ${formatWhen(nextEvent.startsAt, null, timeZone)}` : ' (date TBD)'}`
              : 'Nothing planned'}
          </p>
        </Link>
      ))}
    </section>
  );
}

/** "You won" / "Priya won" / "Priya and Sam won" / "No winner". */
export function resultText(play: DashboardPlay): string {
  if (play.myResult === 'won' && play.winnerNames.length === 1) return 'You won';
  const names = play.winnerNames;
  if (names.length === 0) return 'No winner';
  if (names.length === 1) return `${names[0]} won`;
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)} won`;
}

/** The latest plays across the user's groups (feature doc §4.7, item 4). */
function RecentResults({ plays, timeZone }: { plays: DashboardPlay[]; timeZone: string }) {
  if (plays.length === 0) return null;
  return (
    <section aria-labelledby="results-h" className="tile stack">
      <h2 id="results-h">Recent results</h2>
      <ul className="play-list">
        {plays.map((play) => (
          <li key={play.id}>
            <Link to={`/plays/${play.id}`} className="play-item">
              <GameBox game={play.game} small />
              <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                <strong>{play.game.name}</strong>
                <span className="small muted">
                  {play.groupName} · {formatDay(play.playedAt, timeZone)}
                  {play.event && ` · ${play.event.title}`}
                </span>
                <span className={play.myResult === 'won' ? 'small won' : 'small'}>
                  🏆 {resultText(play)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
