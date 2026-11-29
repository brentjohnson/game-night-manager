import type { MyGroupInvite, User } from '@gnm/api-client';
import { Link, useNavigate } from 'react-router';
import { useMyGroups, useMyInvites, useRespondToInvite } from '../api/groups';
import { RoleChip } from '../components/RoleChip';
import { errorMessage } from '../errors';

export function Home({ user }: { user: User }) {
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="screen-head">
        <div className="stack">
          <span className="label">{today}</span>
          <h1>Evening, {user.displayName.split(' ')[0]}</h1>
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
      <div className="grid-2">
        <YourTurn />
        <MyGroups />
      </div>
    </div>
  );
}

/** Things waiting on the user. For now that's group invites; events and votes join later. */
function YourTurn() {
  const invites = useMyInvites();
  const count = invites.data?.length ?? 0;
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
      {invites.isPending && <p className="muted">Checking…</p>}
      {invites.isError && <p className="hint error">{errorMessage(invites.error)}</p>}
      {invites.data?.length === 0 && (
        <p className="muted">Nothing needs you right now. Start a group and invite your crew.</p>
      )}
      <div className="turn-list">
        {invites.data?.map((invite) => (
          <InviteTurn key={invite.id} invite={invite} />
        ))}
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

function MyGroups() {
  const groups = useMyGroups();
  return (
    <section aria-labelledby="groups-h" className="stack">
      <h2 id="groups-h">My groups</h2>
      {groups.isPending && <p className="muted">Loading…</p>}
      {groups.isError && <p className="hint error">{errorMessage(groups.error)}</p>}
      {groups.data?.items.length === 0 && (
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
      {groups.data?.items.map((group) => (
        <Link key={group.id} className="tile group-card" to={`/groups/${group.id}`}>
          <div className="row between">
            <h3>{group.name}</h3>
            <RoleChip role={group.myRole} />
          </div>
          <p className="small muted">
            {group.memberCount === 1 ? 'Just you so far' : `${group.memberCount} players`}
            {group.description && ` · ${group.description}`}
          </p>
        </Link>
      ))}
    </section>
  );
}
