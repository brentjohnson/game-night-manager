import { useState, type FormEvent } from 'react';
import { useGroupInvites, useInviteUser, useRevokeInvite } from '../../api/groups';
import { Avatar } from '../../components/Avatar';
import { errorMessage } from '../../errors';
import { parseInviteQuery } from '../../invite-query';

export function InvitePanel({ groupId }: { groupId: string }) {
  const invites = useGroupInvites(groupId, true);
  const inviteUser = useInviteUser(groupId);
  const revoke = useRevokeInvite(groupId);
  const [input, setInput] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    setSentTo(null);
    const query = parseInviteQuery(input);
    if ('problem' in query) {
      setProblem(query.problem);
      return;
    }
    setProblem(null);
    inviteUser.mutate(query, {
      onSuccess: (invite) => {
        setInput('');
        setSentTo(invite.invitee.displayName);
      },
    });
  }

  const error = problem ?? (inviteUser.isError ? errorMessage(inviteUser.error) : null);

  return (
    <section className="tile stack">
      <h2>Invite players</h2>
      <form className="field" onSubmit={submit} noValidate>
        <label htmlFor="invite-input">Add by username or email</label>
        <div className="row nowrap">
          <input
            id="invite-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="@username or exact email"
            autoComplete="off"
            aria-invalid={!!error}
            aria-describedby="invite-hint"
          />
          <button className="btn sm" type="submit" disabled={inviteUser.isPending}>
            Invite
          </button>
        </div>
        <span id="invite-hint" className={error ? 'hint error' : 'hint'} role="status">
          {error ??
            (sentTo
              ? `Invite sent to ${sentTo}.`
              : "They'll see the invite on their home page and can accept or decline.")}
        </span>
      </form>

      {invites.data && invites.data.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="label">Waiting for an answer</span>
          {invites.data.map((invite) => (
            <div key={invite.id} className="row between">
              <span className="who">
                <Avatar user={invite.invitee} small />
                {invite.invitee.displayName}
                {invite.invitee.username && (
                  <span className="muted small">@{invite.invitee.username}</span>
                )}
              </span>
              <button
                className="btn sm alt"
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(invite.id)}
              >
                Cancel invite
              </button>
            </div>
          ))}
          {revoke.isError && <p className="hint error">{errorMessage(revoke.error)}</p>}
        </div>
      )}
    </section>
  );
}
