import { ApiError, type User } from '@gnm/api-client';
import { useState, type FormEvent } from 'react';
import { useUpdateMe } from '../api/me';
import { Die } from '../components/Die';
import { normalizeUsername, usernameProblem } from '../username';

const detectedTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export function Onboarding({ user }: { user: User }) {
  const updateMe = useUpdateMe();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState(user.displayName);
  const [timeZone, setTimeZone] = useState(detectedTimeZone);
  const [bggUsername, setBggUsername] = useState('');
  const [touched, setTouched] = useState(false);

  const localProblem = touched ? usernameProblem(username) : null;
  const serverProblem =
    updateMe.error instanceof ApiError && updateMe.error.code === 'USERNAME_TAKEN'
      ? 'That username is taken. Try another.'
      : null;
  const otherError = updateMe.error && !serverProblem ? updateMe.error.message : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (usernameProblem(username)) return;
    updateMe.mutate({
      username: normalizeUsername(username),
      displayName: displayName.trim(),
      timeZone,
      ...(bggUsername.trim() && { bggUsername: bggUsername.trim() }),
    });
  }

  return (
    <div className="wrap onboarding">
      <div className="stack center-text">
        <Die size={48} />
        <h1>Set up your player card</h1>
        <p className="muted">
          You only do this once. Everything except your username can change later.
        </p>
      </div>
      <form className="tile stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="username">Username</label>
          <input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onBlur={() => setTouched(true)}
            autoComplete="username"
            aria-invalid={!!(localProblem || serverProblem)}
            aria-describedby="username-hint"
          />
          <span
            id="username-hint"
            className={localProblem || serverProblem ? 'hint error' : 'hint'}
          >
            {localProblem ??
              serverProblem ??
              'Friends use this to add you to groups. 3–20 letters, digits or _.'}
          </span>
        </div>
        <div className="field">
          <label htmlFor="displayName">Display name</label>
          <input
            id="displayName"
            value={displayName}
            maxLength={50}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="timeZone">Time zone</label>
          <input id="timeZone" value={timeZone} onChange={(e) => setTimeZone(e.target.value)} />
          <span className="hint">Detected from your browser.</span>
        </div>
        <div className="field">
          <label htmlFor="bgg">
            BoardGameGeek username <span className="muted">(optional)</span>
          </label>
          <input id="bgg" value={bggUsername} onChange={(e) => setBggUsername(e.target.value)} />
          <span className="hint">Collection import arrives in a later phase.</span>
        </div>
        {otherError && <p className="hint error">{otherError}</p>}
        <button className="btn big" type="submit" disabled={updateMe.isPending}>
          {updateMe.isPending ? 'Saving…' : "Let's play"}
        </button>
      </form>
    </div>
  );
}
