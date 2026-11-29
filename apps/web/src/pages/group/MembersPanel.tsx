import type { Group, GroupMember, User } from '@gnm/api-client';
import { useNavigate } from 'react-router';
import { useChangeRole, useMembers, useRemoveMember, useTransferOwnership } from '../../api/groups';
import { Avatar } from '../../components/Avatar';
import { RoleChip } from '../../components/RoleChip';
import { errorMessage } from '../../errors';

/** Players and their roles, with the actions the viewer's role allows (feature doc §4.4.2). */
export function MembersPanel({ group, me }: { group: Group; me: User }) {
  const members = useMembers(group.id);
  const changeRole = useChangeRole(group.id);
  const remove = useRemoveMember(group.id);
  const transfer = useTransferOwnership(group.id);
  const navigate = useNavigate();
  const error = changeRole.error ?? remove.error ?? transfer.error;
  const busy = changeRole.isPending || remove.isPending || transfer.isPending;

  const canRemove = (m: GroupMember) =>
    m.user.id !== me.id &&
    (group.myRole === 'owner' || (group.myRole === 'admin' && m.role === 'member'));

  function leave() {
    if (!window.confirm(`Leave ${group.name}?`)) return;
    remove.mutate(me.id, { onSuccess: () => navigate('/') });
  }

  function removeMember(m: GroupMember) {
    if (!window.confirm(`Remove ${m.user.displayName} from ${group.name}?`)) return;
    remove.mutate(m.user.id);
  }

  function makeOwner(m: GroupMember) {
    const ok = window.confirm(
      `Make ${m.user.displayName} the owner of ${group.name}? You'll stay on as an admin.`,
    );
    if (ok) transfer.mutate(m.user.id);
  }

  return (
    <section className="tile stack">
      <div className="tile-head">
        <h2>Players</h2>
        <span className="chip">{group.memberCount}</span>
      </div>
      {members.isPending && <p className="muted">Loading…</p>}
      {members.isError && <p className="hint error">{errorMessage(members.error)}</p>}
      <ul className="member-list">
        {members.data?.map((m) => (
          <li key={m.user.id}>
            <div className="row between">
              <span className="who">
                <Avatar user={m.user} small />
                {m.user.displayName}
                {m.user.id === me.id && <span className="muted small">(you)</span>}
                {m.user.username && <span className="muted small">@{m.user.username}</span>}
              </span>
              <RoleChip role={m.role} />
            </div>
            {(group.myRole === 'owner' && m.role !== 'owner') || canRemove(m) ? (
              <div className="row member-actions">
                {group.myRole === 'owner' && m.role === 'member' && (
                  <button
                    className="btn sm alt"
                    disabled={busy}
                    onClick={() => changeRole.mutate({ userId: m.user.id, role: 'admin' })}
                  >
                    Make admin
                  </button>
                )}
                {group.myRole === 'owner' && m.role === 'admin' && (
                  <button
                    className="btn sm alt"
                    disabled={busy}
                    onClick={() => changeRole.mutate({ userId: m.user.id, role: 'member' })}
                  >
                    Remove admin
                  </button>
                )}
                {group.myRole === 'owner' && m.role !== 'owner' && (
                  <button className="btn sm alt" disabled={busy} onClick={() => makeOwner(m)}>
                    Make owner
                  </button>
                )}
                {canRemove(m) && (
                  <button
                    className="btn sm alt danger"
                    disabled={busy}
                    onClick={() => removeMember(m)}
                  >
                    Remove
                  </button>
                )}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {error && <p className="hint error">{errorMessage(error)}</p>}
      {group.myRole === 'owner' ? (
        <p className="small muted">To leave, make someone else the owner first.</p>
      ) : (
        <div>
          <button className="btn sm alt danger" disabled={busy} onClick={leave}>
            Leave group
          </button>
        </div>
      )}
    </section>
  );
}
