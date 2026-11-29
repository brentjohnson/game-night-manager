import { useAuth0 } from '@auth0/auth0-react';
import { Navigate, Route, Routes } from 'react-router';
import { useMe } from './api/me';
import { AppShell } from './components/AppShell';
import { Home } from './pages/Home';
import { Landing } from './pages/Landing';
import { Onboarding } from './pages/Onboarding';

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
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}
