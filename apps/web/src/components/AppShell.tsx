import { useAuth0 } from '@auth0/auth0-react';
import type { User } from '@gnm/api-client';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Die } from './Die';
import { NotificationBell } from './NotificationBell';

export function AppShell({ user, children }: { user: User; children: ReactNode }) {
  const { logout } = useAuth0();
  return (
    <>
      <header className="app-bar">
        <div className="wrap app-bar-inner">
          <Link to="/" className="logo">
            <Die />
            Game Night
          </Link>
          <div className="row">
            <NotificationBell timeZone={user.timeZone} />
            <span className="token" title={user.displayName}>
              {user.displayName.charAt(0).toUpperCase()}
            </span>
            <button
              className="btn alt sm"
              onClick={() => logout({ logoutParams: { returnTo: window.location.origin } })}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="wrap main">{children}</main>
    </>
  );
}
