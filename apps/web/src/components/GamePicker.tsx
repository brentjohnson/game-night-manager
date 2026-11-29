import type { Game } from '@gnm/api-client';
import { useId, useState, type FormEvent } from 'react';
import { useCreateCustomGame, useGameSearch } from '../api/games';
import { errorMessage } from '../errors';
import { GameBox, GameFacts } from './GameRow';

const toInt = (value: string) => (value.trim() ? Number.parseInt(value, 10) : null);

/**
 * Search the catalog (which falls back to BoardGameGeek on the server) and pick a game. If
 * nothing matches, offer to add it as a custom game.
 */
export function GamePicker({
  onPick,
  excludeIds = [],
  label = 'Find a game',
  disabled,
}: {
  onPick: (game: Game) => void;
  excludeIds?: readonly string[];
  label?: string;
  disabled?: boolean;
}) {
  const inputId = useId();
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const search = useGameSearch(text);
  const results = (search.data ?? []).filter((g) => !excludeIds.includes(g.id));
  const trimmed = text.trim();

  function pick(game: Game) {
    onPick(game);
    setText('');
    setAdding(false);
  }

  return (
    <div className="stack picker" style={{ gap: 8 }}>
      <div className="field">
        <label htmlFor={inputId}>{label}</label>
        <input
          id={inputId}
          type="search"
          value={text}
          placeholder="Type a game name"
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => {
            setText(e.target.value);
            setAdding(false);
          }}
        />
      </div>
      {trimmed.length >= 2 && (
        <div className="picker-results" role="list" aria-label="Matching games">
          {search.isPending && (
            <p className="small muted" role="status">
              {trimmed.length >= 3 ? 'Searching, including BoardGameGeek…' : 'Searching…'}
            </p>
          )}
          {search.isError && <p className="hint error">{errorMessage(search.error)}</p>}
          {results.map((game) => (
            <button
              key={game.id}
              type="button"
              role="listitem"
              className="picker-item"
              disabled={disabled}
              onClick={() => pick(game)}
            >
              <GameBox game={game} small />
              <span style={{ minWidth: 0 }}>
                <b>{game.name}</b>
                <GameFacts game={game} />
              </span>
            </button>
          ))}
          {search.isSuccess && !adding && (
            <button type="button" className="link-btn left" onClick={() => setAdding(true)}>
              {results.length === 0
                ? `No match. Add “${trimmed}” as a custom game`
                : `Not listed? Add “${trimmed}” as a custom game`}
            </button>
          )}
          {adding && (
            <CustomGameForm name={trimmed} onCreated={pick} onCancel={() => setAdding(false)} />
          )}
        </div>
      )}
    </div>
  );
}

function CustomGameForm({
  name: initialName,
  onCreated,
  onCancel,
}: {
  name: string;
  onCreated: (game: Game) => void;
  onCancel: () => void;
}) {
  const create = useCreateCustomGame();
  const [name, setName] = useState(initialName);
  const [minPlayers, setMinPlayers] = useState('');
  const [maxPlayers, setMaxPlayers] = useState('');
  const [playtime, setPlaytime] = useState('');
  const id = useId();

  // A nested <form> isn't allowed inside the event form, so this is a plain group.
  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!name.trim()) return;
    create.mutate(
      {
        name: name.trim(),
        minPlayers: toInt(minPlayers),
        maxPlayers: toInt(maxPlayers),
        maxPlaytime: toInt(playtime),
      },
      { onSuccess: onCreated },
    );
  }

  return (
    <div className="notice stack" style={{ gap: 10 }} role="group" aria-label="New custom game">
      <div className="field">
        <label htmlFor={`${id}-name`}>Game name</label>
        <input
          id={`${id}-name`}
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`${id}-min`}>Min players</label>
          <input
            id={`${id}-min`}
            type="number"
            min={1}
            max={100}
            value={minPlayers}
            onChange={(e) => setMinPlayers(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-max`}>Max players</label>
          <input
            id={`${id}-max`}
            type="number"
            min={1}
            max={100}
            value={maxPlayers}
            onChange={(e) => setMaxPlayers(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-time`}>Playing time (min)</label>
          <input
            id={`${id}-time`}
            type="number"
            min={1}
            max={10000}
            value={playtime}
            onChange={(e) => setPlaytime(e.target.value)}
          />
        </div>
      </div>
      {create.isError && <p className="hint error">{errorMessage(create.error)}</p>}
      <div className="row">
        <button
          type="button"
          className="btn sm"
          disabled={!name.trim() || create.isPending}
          onClick={() => submit()}
        >
          Add game
        </button>
        <button type="button" className="btn sm alt" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
