import type { User } from '@gnm/api-client';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useCreateEvent } from '../../api/events';
import { useGroup, useMembers } from '../../api/groups';
import { Avatar } from '../../components/Avatar';
import { zonedInputToIso } from '../../datetime';
import { errorMessage } from '../../errors';

interface DateRow {
  key: number;
  startsAt: string;
  endsAt: string;
}

let nextKey = 1;
const emptyRow = (): DateRow => ({ key: nextKey++, startsAt: '', endsAt: '' });

export function NewEvent({ user }: { user: User }) {
  const { groupId = '' } = useParams();
  const group = useGroup(groupId);
  const members = useMembers(groupId);
  const create = useCreateEvent(groupId);
  const navigate = useNavigate();

  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [timeZone, setTimeZone] = useState(user.timeZone);
  const [dates, setDates] = useState<DateRow[]>([emptyRow(), emptyRow()]);
  const [deadline, setDeadline] = useState('');
  const [everyone, setEveryone] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);

  const filled = dates.filter((d) => d.startsAt);
  const others = members.data?.filter((m) => m.user.id !== user.id) ?? [];

  function updateDate(key: number, field: 'startsAt' | 'endsAt', value: string) {
    setDates((rows) => rows.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  }

  function togglePick(id: string) {
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submit(publish: boolean) {
    setProblem(null);
    if (publish && filled.length === 0) {
      setProblem('Propose at least one date before sending it to the group.');
      return;
    }
    let dateOptions;
    let availabilityDeadline: string | null = null;
    try {
      dateOptions = filled.map((d) => ({
        startsAt: zonedInputToIso(d.startsAt, timeZone),
        endsAt: d.endsAt ? zonedInputToIso(d.endsAt, timeZone) : null,
      }));
      if (deadline && filled.length > 1) availabilityDeadline = zonedInputToIso(deadline, timeZone);
    } catch {
      setProblem(`Check the time zone: "${timeZone}" isn't one we recognise.`);
      return;
    }
    create.mutate(
      {
        ...(title.trim() && { title: title.trim() }),
        location: location.trim() || null,
        description: description.trim() || null,
        timeZone,
        ...(!everyone && { inviteeIds: [...picked] }),
        dateOptions,
        availabilityDeadline,
        publish,
      },
      { onSuccess: (event) => navigate(`/events/${event.id}`) },
    );
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    submit(true);
  }

  return (
    <div className="stack" style={{ gap: 24, maxWidth: 860 }}>
      <div className="stack">
        <Link to={`/groups/${groupId}`} className="small muted">
          ← {group.data?.group.name ?? 'Group'}
        </Link>
        <h1>New game night</h1>
      </div>
      <form className="stack" style={{ gap: 24 }} onSubmit={onSubmit} noValidate>
        <section className="tile stack">
          <h2>The basics</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ev-title">Title</label>
              <input
                id="ev-title"
                value={title}
                maxLength={100}
                placeholder="Game Night"
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ev-where">Where</label>
              <input
                id="ev-where"
                value={location}
                maxLength={200}
                placeholder="Sam's place"
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="ev-desc">Details</label>
            <textarea
              id="ev-desc"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </section>

        <section className="tile stack">
          <div className="row between">
            <h2>Propose dates</h2>
            <label className="small muted row" style={{ gap: 6 }}>
              Times in
              <input
                className="tz-input"
                aria-label="Time zone"
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
              />
            </label>
          </div>
          <p className="small muted">
            Propose 2 or more dates and the group marks which work. Propose just one and people
            simply RSVP.
          </p>
          <div className="stack" style={{ gap: 10 }}>
            {dates.map((d, i) => (
              <div key={d.key} className="date-opt">
                <div className="field">
                  <label htmlFor={`start-${d.key}`}>Option {i + 1} starts</label>
                  <input
                    id={`start-${d.key}`}
                    type="datetime-local"
                    value={d.startsAt}
                    onChange={(e) => updateDate(d.key, 'startsAt', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`end-${d.key}`}>Ends (optional)</label>
                  <input
                    id={`end-${d.key}`}
                    type="datetime-local"
                    value={d.endsAt}
                    min={d.startsAt || undefined}
                    onChange={(e) => updateDate(d.key, 'endsAt', e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn sm alt"
                  disabled={dates.length === 1}
                  onClick={() => setDates((rows) => rows.filter((r) => r.key !== d.key))}
                  aria-label={`Remove option ${i + 1}`}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <div className="row between">
            <button
              type="button"
              className="btn sm alt"
              disabled={dates.length >= 10}
              onClick={() => setDates((rows) => [...rows, emptyRow()])}
            >
              + Add a date
            </button>
            {filled.length > 1 && (
              <div className="field" style={{ flex: '0 1 280px' }}>
                <label htmlFor="ev-deadline">Answer by (optional)</label>
                <input
                  id="ev-deadline"
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </div>
            )}
          </div>
        </section>

        <section className="tile stack">
          <div className="row between">
            <h2>Who's invited</h2>
            <label className="check bare">
              <input
                type="checkbox"
                checked={everyone}
                onChange={(e) => setEveryone(e.target.checked)}
              />
              Everyone in {group.data?.group.name ?? 'the group'}
            </label>
          </div>
          {!everyone && (
            <div className="check-list">
              <label className="check">
                <input type="checkbox" checked disabled />
                <Avatar user={user} small />
                {user.displayName} (host)
              </label>
              {others.map((m) => (
                <label key={m.user.id} className="check">
                  <input
                    type="checkbox"
                    checked={picked.has(m.user.id)}
                    onChange={() => togglePick(m.user.id)}
                  />
                  <Avatar user={m.user} small />
                  {m.user.displayName}
                </label>
              ))}
            </div>
          )}
        </section>

        {(problem || create.isError) && (
          <p className="hint error" role="alert">
            {problem ?? errorMessage(create.error)}
          </p>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn alt"
            disabled={create.isPending}
            onClick={() => submit(false)}
          >
            Save draft
          </button>
          <button type="submit" className="btn big" disabled={create.isPending}>
            {create.isPending ? 'Sending…' : 'Send to the group'}
          </button>
        </div>
      </form>
    </div>
  );
}
