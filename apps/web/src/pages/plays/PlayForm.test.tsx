import type { Game, GameEvent, Play } from '@gnm/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { winnersText } from '../../components/PlayList';
import { PlayForm } from './PlayForm';
import { canLogPlays } from './PlaysPanel';

vi.mock('../../api/groups', () => ({
  useMembers: () => ({
    isPending: false,
    data: [
      {
        user: { id: 'u1', username: 'riley', displayName: 'Riley', avatarUrl: null },
        role: 'owner',
      },
      { user: { id: 'u2', username: 'sam', displayName: 'Sam', avatarUrl: null }, role: 'member' },
    ],
  }),
}));
vi.mock('../../api/games', () => ({
  useGameSearch: () => ({ data: [], isPending: false }),
  useCreateCustomGame: () => ({ mutate: vi.fn() }),
}));

const azul = {
  id: 'g1',
  name: 'Azul',
  minPlayers: 2,
  maxPlayers: 4,
  minPlaytime: null,
  maxPlaytime: null,
} as Game;

function renderForm(onSubmit = vi.fn()) {
  render(
    <PlayForm
      groupId="grp"
      timeZone="UTC"
      initialGame={azul}
      initialPlayedAt="2026-11-28T20:00:00Z"
      submitLabel="Save play"
      pending={false}
      onSubmit={onSubmit}
    />,
  );
  return onSubmit;
}

describe('PlayForm', () => {
  it('builds participants from members and guests', () => {
    const onSubmit = renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Riley' }));
    fireEvent.change(screen.getByLabelText('Add a guest'), { target: { value: '  Aunt  May ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Score for Riley'), { target: { value: '81.5' } });
    fireEvent.change(screen.getByLabelText('Place for Aunt May'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Riley won'));
    fireEvent.change(screen.getByLabelText('Minutes (optional)'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save play' }));

    expect(onSubmit).toHaveBeenCalledWith({
      gameId: 'g1',
      playedAt: '2026-11-28T20:00:00.000Z',
      durationMinutes: 45,
      notes: null,
      participants: [
        { userId: 'u1', score: 81.5, position: null, isWinner: true },
        { guestName: 'Aunt May', score: null, position: 2, isWinner: false },
      ],
    });
  });

  it('toggles a member off again, and asks for players', () => {
    const onSubmit = renderForm();
    const sam = screen.getByRole('button', { name: 'Sam' });
    fireEvent.click(sam);
    expect(sam).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(sam);
    fireEvent.click(screen.getByRole('button', { name: 'Save play' }));
    expect(screen.getByText('Add at least one player.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("won't add the same guest twice", () => {
    renderForm();
    for (const name of ['Kim', 'kim']) {
      fireEvent.change(screen.getByLabelText('Add a guest'), { target: { value: name } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    }
    expect(screen.getAllByLabelText(/^Score for/)).toHaveLength(1);
    expect(screen.getByText(/already on the list/)).toBeInTheDocument();
  });
});

describe('play helpers', () => {
  const play = (winners: string[]) =>
    ({
      participants: ['Riley', 'Sam', 'Kim'].map((name) => ({
        name,
        isWinner: winners.includes(name),
      })),
    }) as Play;

  it('describes winners', () => {
    expect(winnersText(play([]))).toBe('No winner');
    expect(winnersText(play(['Sam']))).toBe('Sam won');
    expect(winnersText(play(['Riley', 'Sam', 'Kim']))).toBe('Riley, Sam and Kim won');
  });

  it('allows plays once a night has started', () => {
    const now = Date.parse('2026-11-28T20:00:00Z');
    const event = (status: string, startsAt: string | null) => ({ status, startsAt }) as GameEvent;
    expect(canLogPlays(event('completed', '2026-11-20T20:00:00Z'), now)).toBe(true);
    expect(canLogPlays(event('scheduled', '2026-11-28T19:00:00Z'), now)).toBe(true);
    expect(canLogPlays(event('scheduled', '2026-11-28T21:00:00Z'), now)).toBe(false);
    expect(canLogPlays(event('date_polling', null), now)).toBe(false);
  });
});
