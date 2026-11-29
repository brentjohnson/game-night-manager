import type { Game } from '@gnm/api-client';
import type { ReactNode } from 'react';

const range = (min: number | null, max: number | null, unit = '') => {
  if (min === null && max === null) return null;
  if (min === null || max === null || min === max) return `${min ?? max}${unit}`;
  return `${min}–${max}${unit}`;
};

/** Initials on a colored box, standing in for box art until BGG images arrive. */
export function GameBox({ game, small }: { game: Game; small?: boolean }) {
  if (game.thumbnailUrl) {
    return <img className={small ? 'box sm' : 'box'} src={game.thumbnailUrl} alt="" />;
  }
  const initials = game.name
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w))
    .slice(0, 3)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  let hash = 0;
  for (const ch of game.name) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return (
    <div
      className={small ? 'box sm' : 'box'}
      style={{ '--h': hash } as React.CSSProperties}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}

export function GameFacts({ game, players }: { game: Game; players?: number }) {
  const people = range(game.minPlayers, game.maxPlayers);
  const time = range(game.minPlaytime, game.maxPlaytime, ' min');
  const tooMany = players !== undefined && game.maxPlayers !== null && players > game.maxPlayers;
  const tooFew = players !== undefined && game.minPlayers !== null && players < game.minPlayers;
  return (
    <div className="game-facts">
      {people && <span>{people} players</span>}
      {time && <span>{time}</span>}
      {game.year && <span>{game.year}</span>}
      {game.isCustom && <span>Custom game</span>}
      {tooMany && (
        <span className="chip warn-soft">
          Max {game.maxPlayers}, {players} coming
        </span>
      )}
      {tooFew && (
        <span className="chip warn-soft">
          Needs {game.minPlayers}+, {players} coming
        </span>
      )}
    </div>
  );
}

/** One game in a list: box, name and facts, with an optional action on the right. */
export function GameRow({
  game,
  players,
  detail,
  action,
}: {
  game: Game;
  players?: number;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="game-row">
      <GameBox game={game} />
      <div style={{ minWidth: 0 }}>
        <h3>{game.name}</h3>
        <GameFacts game={game} players={players} />
        {detail}
      </div>
      {action ?? <span />}
    </div>
  );
}
