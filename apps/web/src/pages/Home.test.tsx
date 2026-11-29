import type { Dashboard, DashboardEvent, User } from '@gnm/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Home, resultText } from './Home';

const respond = vi.fn();
const rsvp = vi.fn();
const hooks = vi.hoisted(() => ({ dashboard: null as unknown }));

vi.mock('../api/notifications', () => ({
  useDashboard: () => ({ data: hooks.dashboard, isPending: false, isError: false }),
}));
vi.mock('../api/groups', () => ({
  useRespondToInvite: () => ({ mutate: respond, isPending: false, isError: false }),
}));
vi.mock('../api/events', () => ({
  useEventActions: () => ({ setRsvp: { mutate: rsvp, isPending: false, isError: false } }),
}));

const user = { displayName: 'Riley Chen', username: 'riley', timeZone: 'UTC' } as User;
const renderHome = () =>
  render(
    <MemoryRouter>
      <Home user={user} />
    </MemoryRouter>,
  );

const empty: Dashboard = {
  needsResponse: [],
  upcoming: [],
  groups: [],
  recentPlays: [],
  unreadNotificationCount: 0,
};
const event = (overrides: Partial<DashboardEvent> = {}): DashboardEvent => ({
  id: 'e1',
  groupId: 'g1',
  groupName: 'Friday Crew',
  title: 'December Night',
  status: 'scheduled',
  host: { id: 'u2', username: 'sam', displayName: 'Sam', avatarUrl: null },
  isHost: false,
  startsAt: '2026-12-05T01:00:00Z',
  endsAt: null,
  timeZone: 'UTC',
  location: null,
  dateOptionCount: 1,
  myRsvp: 'pending',
  gameSelectionStatus: 'decided',
  candidateCount: 0,
  selectedGameNames: ['Brass'],
  ...overrides,
});

beforeEach(() => {
  respond.mockReset();
  rsvp.mockReset();
  hooks.dashboard = empty;
});

describe('Home', () => {
  it('offers ways in when you have no groups', () => {
    renderHome();
    expect(screen.getByText(/not in any groups yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create one' })).toHaveAttribute('href', '/groups/new');
    expect(screen.getByText(/nothing needs you/i)).toBeInTheDocument();
  });

  it('lists groups with your role and next game night', () => {
    hooks.dashboard = {
      ...empty,
      groups: [
        {
          group: {
            id: 'g1',
            name: 'Friday Crew',
            description: null,
            myRole: 'admin',
            memberCount: 6,
          },
          nextEvent: event({ startsAt: null, status: 'date_polling' }),
        },
      ],
    };
    renderHome();
    const card = screen.getByRole('link', { name: /Friday Crew/ });
    expect(card).toHaveAttribute('href', '/groups/g1');
    expect(card).toHaveTextContent('Admin');
    expect(card).toHaveTextContent('6 players');
    expect(card).toHaveTextContent('Next: December Night (date TBD)');
  });

  it('answers a group invite', () => {
    hooks.dashboard = {
      ...empty,
      needsResponse: [
        {
          kind: 'group_invite',
          invite: {
            id: 'i1',
            group: { id: 'g2', name: 'Sunday Strategy', description: null, memberCount: 5 },
            invitedBy: { id: 'u2', username: 'morgan', displayName: 'Morgan', avatarUrl: null },
            createdAt: '2026-11-28T20:00:00Z',
          },
          event: null,
          deadline: null,
        },
      ],
    };
    renderHome();
    expect(screen.getByText(/Morgan invited you to/)).toHaveTextContent('Sunday Strategy');
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(respond).toHaveBeenCalledWith({ inviteId: 'i1', accept: false });
  });

  it('links to the date poll and the vote, with deadlines', () => {
    hooks.dashboard = {
      ...empty,
      needsResponse: [
        {
          kind: 'vote',
          invite: null,
          event: event({ candidateCount: 4 }),
          deadline: '2026-12-02T18:00:00Z',
        },
        {
          kind: 'mark_dates',
          invite: null,
          event: event({
            id: 'e2',
            title: 'Poll Night',
            status: 'date_polling',
            dateOptionCount: 3,
          }),
          deadline: null,
        },
      ],
    };
    renderHome();
    expect(screen.getByText('2 things need you')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vote' })).toHaveAttribute('href', '/events/e1');
    expect(screen.getByText(/4 games, thumbs-up vote/)).toHaveTextContent(/Closes/);
    expect(screen.getByRole('link', { name: 'Mark dates' })).toHaveAttribute('href', '/events/e2');
  });

  it('RSVPs from the dashboard', () => {
    hooks.dashboard = {
      ...empty,
      needsResponse: [{ kind: 'rsvp', invite: null, event: event(), deadline: null }],
    };
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Going' }));
    expect(rsvp).toHaveBeenCalledWith('going');
  });

  it('shows upcoming nights with status, games and RSVP', () => {
    hooks.dashboard = { ...empty, upcoming: [event({ myRsvp: 'going', isHost: true })] };
    renderHome();
    expect(screen.getByRole('link', { name: 'December Night' })).toHaveAttribute(
      'href',
      '/events/e1',
    );
    expect(screen.getByText(/You're hosting/)).toBeInTheDocument();
    expect(screen.getByText('Brass')).toBeInTheDocument();
    expect(screen.getByText("You're going")).toBeInTheDocument();
  });

  it('shows recent results, and hides the section when there are none', () => {
    renderHome();
    expect(screen.queryByText('Recent results')).not.toBeInTheDocument();
    hooks.dashboard = {
      ...empty,
      recentPlays: [
        {
          id: 'p1',
          groupId: 'g1',
          groupName: 'Friday Crew',
          game: { id: 'gm', name: 'Brass', thumbnailUrl: null } as never,
          playedAt: '2026-11-28T20:00:00Z',
          event: { id: 'e1', title: 'December Night' },
          playerCount: 3,
          winnerNames: ['Riley Chen'],
          myResult: 'won',
        },
      ],
    };
    renderHome();
    const item = screen.getByRole('link', { name: /Brass/ });
    expect(item).toHaveAttribute('href', '/plays/p1');
    expect(item).toHaveTextContent('Friday Crew');
    expect(item).toHaveTextContent('December Night');
    expect(item).toHaveTextContent('You won');
  });
});

describe('resultText', () => {
  const play = (winnerNames: string[], myResult: 'won' | 'played' | null = null) =>
    ({ winnerNames, myResult }) as never;
  it.each([
    [play([]), 'No winner'],
    [play(['Sam']), 'Sam won'],
    [play(['Riley'], 'won'), 'You won'],
    [play(['Riley', 'Sam'], 'won'), 'Riley and Sam won'],
    [play(['A', 'B', 'C'], 'played'), 'A, B and C won'],
  ])('%#', (p, text) => {
    expect(resultText(p)).toBe(text);
  });
});
