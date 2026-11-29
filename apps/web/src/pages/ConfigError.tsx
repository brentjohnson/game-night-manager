export function ConfigError({ missing }: { missing: string[] }) {
  return (
    <div className="wrap main stack">
      <h1>Almost ready</h1>
      <p>
        The web app is missing its Auth0 settings. Add these to <code>apps/web/.env.local</code>:
      </p>
      <ul>
        {missing.map((name) => (
          <li key={name}>
            <code>{name}</code>
          </li>
        ))}
      </ul>
      <p className="muted">See apps/web/.env.example and docs/auth0-setup.md.</p>
    </div>
  );
}
