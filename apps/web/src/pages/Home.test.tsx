import type { User } from '@gnm/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Home } from './Home';

const mutate = vi.fn();
const hooks = vi.hoisted(() => ({
  invites: [] as unknown[],
  groups: [] as unknown[],
}));

vi.mock('../api/groups', () => ({
  useMyInvites: () => ({ data: hooks.invites, isPending: false, isError: false }),
  useMyGroups: () => ({ data: { items: hooks.groups }, isPending: false, isError: false }),
  useRespondToInvite: () => ({ mutate, isPending: false, isError: false }),
}));

const user = { displayName: 'Riley Chen', username: 'riley' } as User;
const renderHome = () =>
  render(
    <MemoryRouter>
      <Home user={user} />
    </MemoryRouter>,
  );

beforeEach(() => {
  mutate.mockReset();
  hooks.invites = [];
  hooks.groups = [];
});

describe('Home', () => {
  it('offers ways in when you have no groups', () => {
    renderHome();
    expect(screen.getByText(/not in any groups yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create one' })).toHaveAttribute('href', '/groups/new');
  });

  it('lists groups with your role', () => {
    hooks.groups = [
      { id: 'g1', name: 'Friday Crew', description: null, myRole: 'admin', memberCount: 6 },
    ];
    renderHome();
    const card = screen.getByRole('link', { name: /Friday Crew/ });
    expect(card).toHaveAttribute('href', '/groups/g1');
    expect(card).toHaveTextContent('Admin');
    expect(card).toHaveTextContent('6 players');
  });

  it('shows pending invites and answers them', () => {
    hooks.invites = [
      {
        id: 'i1',
        group: { id: 'g2', name: 'Sunday Strategy', description: null, memberCount: 5 },
        invitedBy: { id: 'u2', username: 'morgan', displayName: 'Morgan', avatarUrl: null },
        createdAt: '2026-11-28T20:00:00Z',
      },
    ];
    renderHome();
    expect(screen.getByText('1 thing needs you')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Morgan invited you to Sunday Strategy/ }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(mutate).toHaveBeenCalledWith({ inviteId: 'i1', accept: false });
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(mutate).toHaveBeenLastCalledWith(
      { inviteId: 'i1', accept: true },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });
});
