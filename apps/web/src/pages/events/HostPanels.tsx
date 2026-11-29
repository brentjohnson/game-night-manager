import type { GameEvent, User } from '@gnm/api-client';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useAvailability, useDeleteEvent, useEventActions } from '../../api/events';
import { useMembers } from '../../api/groups';
import { Avatar } from '../../components/Avatar';
import { formatWhen, isoToZonedInput, zonedInputToIso } from '../../datetime';
import { errorCode, errorMessage } from '../../errors';

/** "Lock it in": the host picks the final date, with the tally's suggestion preselected. */
export function ConfirmDatePanel({ event, me }: { event: GameEvent; me: User }) {
  const tally = useAvailability(event.id, true);
  const actions = useEventActions(event.id);
  const [choice, setChoice] = useState<string>('');
  const options = tally.data?.options ?? [];
  const selected = choice || tally.data?.bestDateOptionId || options[0]?.dateOption.id || '';
  const waiting = event.invitees.filter((i) => !i.answeredAllDates).map((i) => i.user.displayName);

  return (
    <section className="tile stack">
      <div className="row between">
        <h2>Lock it in</h2>
        <span className="chip">Host only</span>
      </div>
      {waiting.length > 0 && (
        <p className="muted">
          Still waiting on {waiting.join(', ')}. You can confirm whenever you're ready.
        </p>
      )}
      <div className="row">
        <div className="field" style={{ flex: '1 1 220px' }}>
          <label htmlFor="final-date">Final date</label>
          <select id="final-date" value={selected} onChange={(e) => setChoice(e.target.value)}>
            {options.map((o) => (
              <option key={o.dateOption.id} value={o.dateOption.id}>
                {formatWhen(o.dateOption.startsAt, o.dateOption.endsAt, me.timeZone)} ({o.yes} yes,{' '}
                {o.no} no)
              </option>
            ))}
          </select>
        </div>
        <button
          className="btn green"
          style={{ alignSelf: 'flex-end' }}
          disabled={!selected || actions.confirmDate.isPending}
          onClick={() => actions.confirmDate.mutate(selected)}
        >
          Confirm date
        </button>
      </div>
      <p className="small muted">
        Yes answers become "Going", if-needed becomes "Maybe", no becomes "Can't". Everyone can
        change their RSVP.
      </p>
      {actions.confirmDate.isError && (
        <p className="hint error">{errorMessage(actions.confirmDate.error)}</p>
      )}
    </section>
  );
}

/** Edit details, add dates, change invitees, and end the event. Host only. */
export function HostToolsPanel({
  event,
  etag,
  me,
}: {
  event: GameEvent;
  etag: string | null;
  me: User;
}) {
  const actions = useEventActions(event.id);
  const del = useDeleteEvent(event.id, event.groupId);
  const navigate = useNavigate();
  const undecided = event.status === 'draft' || event.status === 'date_polling';
  const open = event.status !== 'completed' && event.status !== 'cancelled';
  const started = event.startsAt !== null && Date.parse(event.startsAt) <= Date.now();
  const error =
    actions.publish.error ?? actions.complete.error ?? actions.addDateOption.error ?? del.error;

  return (
    <section className="tile stack">
      <div className="row between">
        <h2>Host tools</h2>
        <span className="chip">Host only</span>
      </div>
      {event.status === 'draft' && (
        <div className="notice stack" style={{ gap: 8 }}>
          <p className="small">
            This is a draft: only you can see it.{' '}
            {event.dateOptions.length === 0
              ? 'Add a date to publish it.'
              : event.dateOptions.length === 1
                ? 'Publishing schedules it and asks everyone to RSVP.'
                : 'Publishing opens the date poll.'}
          </p>
          <div className="row">
            <button
              className="btn sm"
              disabled={event.dateOptions.length === 0 || actions.publish.isPending}
              onClick={() => actions.publish.mutate(undefined)}
            >
              Send to the group
            </button>
            <button
              className="btn sm alt danger"
              disabled={del.isPending}
              onClick={() => {
                if (window.confirm('Delete this draft?')) {
                  del.mutate(undefined, { onSuccess: () => navigate(`/groups/${event.groupId}`) });
                }
              }}
            >
              Delete draft
            </button>
          </div>
        </div>
      )}
      {undecided && <AddDateForm event={event} />}
      {event.status === 'scheduled' && (
        <div className="row">
          <button
            className="btn sm alt"
            disabled={!started || actions.complete.isPending}
            title={started ? undefined : 'Available once the game night has started'}
            onClick={() => actions.complete.mutate(undefined)}
          >
            Mark as played
          </button>
        </div>
      )}
      {error && <p className="hint error">{errorMessage(error)}</p>}
      {open && (
        <details>
          <summary className="small">Edit details</summary>
          <EditDetailsForm key={etag} event={event} etag={etag} />
        </details>
      )}
      {open && (
        <details>
          <summary className="small">Change who's invited</summary>
          <InviteesForm event={event} me={me} />
        </details>
      )}
    </section>
  );
}

function AddDateForm({ event }: { event: GameEvent }) {
  const actions = useEventActions(event.id);
  const [startsAt, setStartsAt] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!startsAt) return;
    actions.addDateOption.mutate(
      { startsAt: zonedInputToIso(startsAt, event.timeZone) },
      { onSuccess: () => setStartsAt('') },
    );
  }

  return (
    <form className="row" onSubmit={submit}>
      <div className="field" style={{ flex: '1 1 220px' }}>
        <label htmlFor="add-date">Propose another date ({event.timeZone})</label>
        <input
          id="add-date"
          type="datetime-local"
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
        />
      </div>
      <button
        className="btn sm alt"
        style={{ alignSelf: 'flex-end' }}
        type="submit"
        disabled={!startsAt || actions.addDateOption.isPending || event.dateOptions.length >= 10}
      >
        Add date
      </button>
    </form>
  );
}

function EditDetailsForm({ event, etag }: { event: GameEvent; etag: string | null }) {
  const actions = useEventActions(event.id);
  const [title, setTitle] = useState(event.title);
  const [location, setLocation] = useState(event.location ?? '');
  const [description, setDescription] = useState(event.description ?? '');
  const [deadline, setDeadline] = useState(
    event.availabilityDeadline ? isoToZonedInput(event.availabilityDeadline, event.timeZone) : '',
  );
  const gs = event.gameSelection;
  const modeLocked = gs.mode === 'host_list' && gs.status !== 'not_started';
  const [gameMode, setGameMode] = useState(gs.mode);
  const [votingDeadline, setVotingDeadline] = useState(
    gs.votingDeadline ? isoToZonedInput(gs.votingDeadline, event.timeZone) : '',
  );
  const [liveResults, setLiveResults] = useState(gs.liveResults);
  const votingEditable =
    gameMode === 'host_list' && gs.status !== 'voting_closed' && gs.status !== 'decided';

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (
      gameMode !== gs.mode &&
      !window.confirm(
        'Changing how games are chosen clears the current games and shortlist. Continue?',
      )
    ) {
      return;
    }
    actions.update.mutate({
      etag,
      patch: {
        title: title.trim(),
        location: location.trim() || null,
        description: description.trim() || null,
        availabilityDeadline: deadline ? zonedInputToIso(deadline, event.timeZone) : null,
        ...(gameMode !== gs.mode && { gameMode }),
        ...(votingEditable && {
          votingDeadline: votingDeadline ? zonedInputToIso(votingDeadline, event.timeZone) : null,
          liveResults,
        }),
      },
    });
  }

  return (
    <form className="stack" style={{ marginTop: 12 }} onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="edit-title">Title</label>
        <input
          id="edit-title"
          value={title}
          maxLength={100}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="edit-where">Where</label>
        <input
          id="edit-where"
          value={location}
          maxLength={200}
          onChange={(e) => setLocation(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="edit-desc">Details</label>
        <textarea
          id="edit-desc"
          rows={3}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      {event.status === 'date_polling' && (
        <div className="field">
          <label htmlFor="edit-deadline">Answer by ({event.timeZone})</label>
          <input
            id="edit-deadline"
            type="datetime-local"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </div>
      )}
      <div className="field">
        <label htmlFor="edit-mode">How games are chosen</label>
        <select
          id="edit-mode"
          value={gameMode}
          disabled={modeLocked}
          onChange={(e) => setGameMode(e.target.value as typeof gameMode)}
        >
          <option value="fixed">You pick</option>
          <option value="host_list">Shortlist vote</option>
        </select>
        {modeLocked && <span className="small muted">Locked once voting has opened.</span>}
      </div>
      {votingEditable && (
        <>
          <div className="field">
            <label htmlFor="edit-vote-deadline">Voting closes ({event.timeZone})</label>
            <input
              id="edit-vote-deadline"
              type="datetime-local"
              value={votingDeadline}
              onChange={(e) => setVotingDeadline(e.target.value)}
            />
          </div>
          <label className="check" style={{ width: 'max-content', maxWidth: '100%' }}>
            <input
              type="checkbox"
              checked={liveResults}
              onChange={(e) => setLiveResults(e.target.checked)}
            />
            Show results while voting is open
          </label>
        </>
      )}
      {actions.update.isError && (
        <p className="hint error">
          {errorCode(actions.update.error) === 'PRECONDITION_FAILED'
            ? 'This game night changed while you were editing. Your form has the latest version now; check it and save again.'
            : errorMessage(actions.update.error)}
        </p>
      )}
      <div>
        <button className="btn sm" type="submit" disabled={actions.update.isPending}>
          Save details
        </button>
      </div>
    </form>
  );
}

function InviteesForm({ event, me }: { event: GameEvent; me: User }) {
  const members = useMembers(event.groupId);
  const actions = useEventActions(event.id);
  const [picked, setPicked] = useState(() => new Set(event.invitees.map((i) => i.user.id)));
  const others = members.data?.filter((m) => m.user.id !== me.id) ?? [];

  function toggle(id: string) {
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <div className="check-list">
        {others.map((m) => (
          <label key={m.user.id} className="check">
            <input
              type="checkbox"
              checked={picked.has(m.user.id)}
              onChange={() => toggle(m.user.id)}
            />
            <Avatar user={m.user} small />
            {m.user.displayName}
          </label>
        ))}
      </div>
      <p className="small muted">Removing someone deletes their answers.</p>
      {actions.replaceInvitees.isError && (
        <p className="hint error">{errorMessage(actions.replaceInvitees.error)}</p>
      )}
      <div>
        <button
          className="btn sm"
          disabled={actions.replaceInvitees.isPending}
          onClick={() => actions.replaceInvitees.mutate([...picked])}
        >
          Save invitees
        </button>
      </div>
    </div>
  );
}
