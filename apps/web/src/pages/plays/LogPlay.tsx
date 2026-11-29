import type { GameEvent, User } from '@gnm/api-client';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useEvent } from '../../api/events';
import { useGroup } from '../../api/groups';
import { useLogPlay } from '../../api/plays';
import { errorMessage } from '../../errors';
import { memberRow, PlayForm, type PlayerRow } from './PlayForm';

/** Who probably played: invitees who said they're going, else everyone invited. */
function likelyPlayers(event: GameEvent): PlayerRow[] {
  const going = event.invitees.filter((i) => i.rsvp === 'going');
  return (going.length > 0 ? going : event.invitees).map((i) => memberRow(i.user));
}

export function LogPlay({ user }: { user: User }) {
  const { groupId = '' } = useParams();
  const [search] = useSearchParams();
  const eventId = search.get('eventId') ?? '';
  const group = useGroup(groupId);
  const event = useEvent(eventId);
  const logPlay = useLogPlay(groupId);
  const navigate = useNavigate();

  if (group.isError) return <p className="hint error">{errorMessage(group.error)}</p>;
  if (group.isPending || (eventId && event.isPending)) return <p className="muted">Loading…</p>;
  if (eventId && event.isError) return <p className="hint error">{errorMessage(event.error)}</p>;

  const night = eventId ? event.data?.event : undefined;
  const selected = night?.gameSelection.selectedGames ?? [];
  const back = night ? `/events/${night.id}` : `/groups/${groupId}`;

  return (
    <div className="stack" style={{ gap: 24, maxWidth: 720 }}>
      <div className="stack">
        <Link to={back} className="small muted">
          ← {night ? night.title : group.data.group.name}
        </Link>
        <span className="label">{group.data.group.name}</span>
        <h1>Log a play</h1>
      </div>
      <PlayForm
        groupId={groupId}
        timeZone={user.timeZone}
        initialGame={selected.length === 1 ? selected[0] : null}
        initialPlayedAt={night?.startsAt ?? new Date().toISOString()}
        initialRows={night ? likelyPlayers(night) : []}
        submitLabel="Save play"
        pending={logPlay.isPending}
        error={logPlay.isError ? errorMessage(logPlay.error) : null}
        onSubmit={(values) =>
          logPlay.mutate(
            { ...values, ...(night ? { eventId: night.id } : {}) },
            { onSuccess: (play) => navigate(`/plays/${play.id}`, { replace: true }) },
          )
        }
        onCancel={() => navigate(back)}
      />
    </div>
  );
}
