import { useAuth0 } from '@auth0/auth0-react';
import { Navigate, Route, Routes } from 'react-router';
import { useMe } from './api/me';
import { AppShell } from './components/AppShell';
import { EventPage } from './pages/events/EventPage';
import { NewEvent } from './pages/events/NewEvent';
import { GroupPage } from './pages/group/GroupPage';
import { Home } from './pages/Home';
import { Join } from './pages/Join';
import { Landing } from './pages/Landing';
import { NewGroup } from './pages/NewGroup';
import { Onboarding } from './pages/Onboarding';
import { LogPlay } from './pages/plays/LogPlay';
import { PlayPage } from './pages/plays/PlayPage';

export function App() {
  const { isLoading, isAuthenticated, error } = useAuth0();
  const me = useMe(isAuthenticated);

  if (isLoading) return <p className="center muted">Shuffling the deck…</p>;
  if (error) return <p className="center">Sign-in failed: {error.message}</p>;
  if (!isAuthenticated) return <Landing />;
  if (me.isPending) return <p className="center muted">Setting up your table…</p>;
  if (me.isError) return <p className="center">Could not load your account: {me.error.message}</p>;
  if (me.data.needsOnboarding) return <Onboarding user={me.data} />;

  return (
    <AppShell user={me.data}>
      <Routes>
        <Route path="/" element={<Home user={me.data} />} />
        <Route path="/groups/new" element={<NewGroup />} />
        <Route path="/groups/:groupId" element={<GroupPage user={me.data} />} />
        <Route path="/groups/:groupId/events/new" element={<NewEvent user={me.data} />} />
        <Route path="/events/:eventId" element={<EventPage user={me.data} />} />
        <Route path="/groups/:groupId/plays/new" element={<LogPlay user={me.data} />} />
        <Route path="/plays/:playId" element={<PlayPage user={me.data} />} />
        <Route path="/join" element={<Join />} />
        <Route path="/join/:token" element={<Join />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}
