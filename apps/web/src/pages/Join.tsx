import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useJoinGroup, useJoinPreview } from '../api/groups';
import { errorMessage } from '../errors';

/** `/join` lets people type a short code; `/join/{token}` is where shared links land. */
export function Join() {
  const { token } = useParams();
  return token ? <JoinConfirm token={token} /> : <EnterCode />;
}

function EnterCode() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const cleaned = code.trim().replace(/\s+/g, '');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (cleaned.length >= 8) navigate(`/join/${encodeURIComponent(cleaned)}`);
  }

  return (
    <div className="narrow stack" style={{ gap: 20 }}>
      <div className="stack">
        <Link to="/" className="small muted">
          ← Home
        </Link>
        <h1>Join with a code</h1>
        <p className="muted">Ask someone in the group for its join code or link.</p>
      </div>
      <form className="tile stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="join-code">Code</label>
          <input
            id="join-code"
            className="code-input"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="TQ7M-4KXA"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
          />
        </div>
        <button className="btn big" type="submit" disabled={cleaned.length < 8}>
          Find group
        </button>
      </form>
    </div>
  );
}

function JoinConfirm({ token }: { token: string }) {
  const preview = useJoinPreview(token);
  const join = useJoinGroup(token);
  const navigate = useNavigate();

  return (
    <div className="narrow stack" style={{ gap: 20 }}>
      <Link to="/" className="small muted">
        ← Home
      </Link>
      {preview.isPending && <p className="muted">Looking up the group…</p>}
      {preview.isError && (
        <div className="tile stack">
          <h1>Can't join</h1>
          <p>{errorMessage(preview.error)}</p>
          <div>
            <Link className="btn alt" to="/join">
              Try a code
            </Link>
          </div>
        </div>
      )}
      {preview.data && (
        <div className="tile stack center-text">
          <span className="label">You're invited to join</span>
          <h1>{preview.data.group.name}</h1>
          {preview.data.group.description && (
            <p className="muted">{preview.data.group.description}</p>
          )}
          <p className="small muted">
            {preview.data.group.memberCount}{' '}
            {preview.data.group.memberCount === 1 ? 'player' : 'players'}
          </p>
          {preview.data.alreadyMember ? (
            <Link className="btn big" to={`/groups/${preview.data.group.id}`}>
              You're already in. Open the group
            </Link>
          ) : (
            <button
              className="btn big"
              disabled={join.isPending}
              onClick={() =>
                join.mutate(undefined, { onSuccess: (group) => navigate(`/groups/${group.id}`) })
              }
            >
              {join.isPending ? 'Joining…' : 'Join group'}
            </button>
          )}
          {join.isError && <p className="hint error">{errorMessage(join.error)}</p>}
        </div>
      )}
    </div>
  );
}
