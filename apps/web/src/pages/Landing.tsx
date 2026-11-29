import { useAuth0 } from '@auth0/auth0-react';

export function Landing() {
  const { loginWithRedirect } = useAuth0();
  return (
    <div className="landing wrap">
      <div className="lid">
        <div className="lid-top">
          <h1 className="lid-title">
            Game
            <br />
            Night
          </h1>
          <p className="lid-sub">
            Pick a date, vote on the game, and keep score. No group-chat chaos.
          </p>
        </div>
        <div className="lid-strip">
          <div>
            <b>2–∞</b>
            <span>Players</span>
          </div>
          <div>
            <b>30 sec</b>
            <span>Setup</span>
          </div>
          <div>
            <b>10+</b>
            <span>Ages</span>
          </div>
        </div>
      </div>
      <button className="btn big" onClick={() => loginWithRedirect()}>
        Sign in or create an account
      </button>
      <p className="small muted">
        Google, Apple, Discord, email and more. Sign-in is handled by Auth0.
      </p>
    </div>
  );
}
