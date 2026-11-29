import type { Play } from '@gnm/api-client';
import { Link } from 'react-router';
import { formatDay } from '../datetime';
import { GameBox } from './GameRow';

/** "Priya won" / "Priya and Sam tied" / "No winner". */
export function winnersText(play: Play): string {
  const winners = play.participants.filter((p) => p.isWinner).map((p) => p.name);
  if (winners.length === 0) return 'No winner';
  if (winners.length === 1) return `${winners[0]} won`;
  return `${winners.slice(0, -1).join(', ')} and ${winners.at(-1)} won`;
}

/** Compact rows of plays: box, game, when, winners. */
export function PlayList({
  plays,
  timeZone,
  showEvent = true,
}: {
  plays: Play[];
  timeZone: string;
  showEvent?: boolean;
}) {
  return (
    <ul className="play-list">
      {plays.map((play) => (
        <li key={play.id}>
          <Link to={`/plays/${play.id}`} className="play-item">
            <GameBox game={play.game} small />
            <span className="stack" style={{ gap: 2, minWidth: 0 }}>
              <strong>{play.game.name}</strong>
              <span className="small muted">
                {formatDay(play.playedAt, timeZone)}
                {showEvent && play.event && ` · ${play.event.title}`} · {play.participants.length}{' '}
                {play.participants.length === 1 ? 'player' : 'players'}
              </span>
              <span className="small">🏆 {winnersText(play)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
