import type { User } from '@gnm/api-client';
import { Link, useParams } from 'react-router';
import { useGroup } from '../../api/groups';
import { errorMessage } from '../../errors';
import { InvitePanel } from './InvitePanel';
import { JoinLinksPanel } from './JoinLinksPanel';
import { MembersPanel } from './MembersPanel';
import { SettingsPanel } from './SettingsPanel';

export function GroupPage({ user }: { user: User }) {
  const { groupId = '' } = useParams();
  const query = useGroup(groupId);

  if (query.isPending) return <p className="muted">Loading the group…</p>;
  if (query.isError) {
    return (
      <div className="stack">
        <p className="hint error">{errorMessage(query.error)}</p>
        <Link to="/">Back home</Link>
      </div>
    );
  }

  const { group, etag } = query.data;
  const canManage = group.myRole === 'owner' || group.myRole === 'admin';
  const roleText = {
    owner: "You're the owner",
    admin: "You're an admin",
    member: "You're a member",
  }[group.myRole];

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="screen-head">
        <div className="stack">
          <Link to="/" className="small muted">
            ← Home
          </Link>
          <span className="label">Group · {roleText}</span>
          <h1>{group.name}</h1>
          {group.description && <p className="muted">{group.description}</p>}
        </div>
      </div>

      <div className="grid-2">
        <div className="stack" style={{ gap: 24 }}>
          <section className="tile stack">
            <div className="tile-head">
              <h2>Game nights</h2>
            </div>
            <p className="muted">Scheduling game nights is coming next.</p>
          </section>
          {/* Keyed by ETag so the form resets when the group changes underneath it. */}
          {canManage && <SettingsPanel key={etag} group={group} etag={etag} />}
        </div>

        <div className="stack" style={{ gap: 24 }}>
          <MembersPanel group={group} me={user} />
          {canManage && <InvitePanel groupId={group.id} />}
          {canManage && <JoinLinksPanel groupId={group.id} />}
        </div>
      </div>
    </div>
  );
}
