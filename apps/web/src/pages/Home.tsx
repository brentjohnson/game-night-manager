import type { User } from '@gnm/api-client';

export function Home({ user }: { user: User }) {
  return (
    <div className="stack">
      <span className="label">@{user.username}</span>
      <h1>Evening, {user.displayName.split(' ')[0]}</h1>
      <section className="tile stack">
        <h2>Your table is set</h2>
        <p className="muted">
          Groups, game nights and voting arrive in Phase 1. For now, this page proves the whole path
          works: Auth0 sign-in, a verified access token, and your account on the API.
        </p>
        <dl className="facts">
          <dt>Time zone</dt>
          <dd>{user.timeZone}</dd>
          <dt>BGG</dt>
          <dd>{user.bggUsername ?? 'Not linked'}</dd>
          <dt>Member since</dt>
          <dd>{new Date(user.createdAt).toLocaleDateString()}</dd>
        </dl>
      </section>
    </div>
  );
}
