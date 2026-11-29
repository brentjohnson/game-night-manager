import type { Availability, GameEvent, User } from '@gnm/api-client';
import { useEffect, useState } from 'react';
import { useAvailability, useEventActions, useRemoveDateOption } from '../../api/events';
import { Avatar } from '../../components/Avatar';
import { formatDay, formatTime, formatWhen } from '../../datetime';
import { errorMessage } from '../../errors';

const NEXT: Record<string, Availability | undefined> = {
  none: 'yes',
  yes: 'if_needed',
  if_needed: 'no',
  no: undefined,
};
type Answer = Availability | 'none';
const SYMBOL: Record<Answer, string> = { yes: '✓', if_needed: '~', no: '✕', none: '?' };
const WORD: Record<Answer, string> = {
  yes: 'yes',
  if_needed: 'if needed',
  no: 'no',
  none: 'no answer',
};

/** Invitees × date options. Your own row is editable: tap to cycle yes → if needed → no. */
export function DatePoll({ event, me }: { event: GameEvent; me: User }) {
  const tally = useAvailability(event.id, true);
  const actions = useEventActions(event.id);
  const removeOption = useRemoveDateOption(event.id);
  const tz = me.timeZone;
  const open = event.status === 'date_polling';
  const canAnswer = open && event.viewer.isInvitee;

  // A local draft of my answers, so tapping is instant; "Save" sends them in one call.
  const serverMine = Object.fromEntries(
    event.viewer.availability.map((a) => [a.dateOptionId, a.availability]),
  ) as Record<string, Availability>;
  const [mine, setMine] = useState(serverMine);
  const serverKey = JSON.stringify(serverMine);
  useEffect(() => setMine(JSON.parse(serverKey)), [serverKey]);
  const dirty = JSON.stringify(mine) !== serverKey;

  function cycle(optionId: string) {
    setMine((m) => {
      const next = NEXT[m[optionId] ?? 'none'];
      const copy = { ...m };
      if (next) copy[optionId] = next;
      else delete copy[optionId];
      return copy;
    });
  }

  function save() {
    actions.setAvailability.mutate(
      Object.entries(mine).map(([dateOptionId, availability]) => ({ dateOptionId, availability })),
    );
  }

  const options = tally.data?.options ?? [];
  const best = tally.data?.bestDateOptionId;

  return (
    <section className="tile stack">
      <div className="tile-head">
        <h2>When can everyone play?</h2>
        {event.availabilityDeadline && open && (
          <span className="small deadline">
            Answer by {formatWhen(event.availabilityDeadline, null, tz)}
          </span>
        )}
      </div>
      {tally.isPending && <p className="muted">Loading answers…</p>}
      {tally.isError && <p className="hint error">{errorMessage(tally.error)}</p>}
      {tally.data && (
        <div className="scroll-x">
          <table className="matrix">
            <thead>
              <tr>
                <th>Player</th>
                {options.map((o) => (
                  <th
                    key={o.dateOption.id}
                    className={`opt ${o.dateOption.id === best && open ? 'best' : ''}`}
                  >
                    <span className="when">{formatDay(o.dateOption.startsAt, tz)}</span>
                    {formatTime(o.dateOption.startsAt, tz)}
                    {o.dateOption.id === best && open && ' · Best fit'}
                    {event.viewer.isHost && open && options.length > 1 && (
                      <button
                        className="link-btn"
                        aria-label={`Withdraw ${formatWhen(o.dateOption.startsAt, null, tz)}`}
                        disabled={removeOption.isPending}
                        onClick={() => {
                          if (window.confirm('Withdraw this date? Its answers will be deleted.')) {
                            removeOption.mutate(o.dateOption.id);
                          }
                        }}
                      >
                        withdraw
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tally.data.rows.map((row) => {
                const isMe = row.user.id === me.id;
                const answers = isMe
                  ? mine
                  : Object.fromEntries(row.answers.map((a) => [a.dateOptionId, a.availability]));
                return (
                  <tr key={row.user.id} className={isMe ? 'me' : undefined}>
                    <td>
                      <span className="who">
                        <Avatar user={row.user} small />
                        {isMe ? 'You' : row.user.displayName}
                      </span>
                    </td>
                    {options.map((o) => {
                      const value: Answer = answers[o.dateOption.id] ?? 'none';
                      const label = `${formatDay(o.dateOption.startsAt, tz)}: ${WORD[value]}`;
                      return (
                        <td key={o.dateOption.id} className="cell">
                          {isMe && canAnswer ? (
                            <button
                              className="av"
                              data-v={value}
                              aria-label={label}
                              onClick={() => cycle(o.dateOption.id)}
                            >
                              {SYMBOL[value]}
                            </button>
                          ) : (
                            <span className="av" data-v={value} aria-label={label} role="img">
                              {SYMBOL[value]}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td className="label">Yes / if needed</td>
                {options.map((o) => (
                  <td key={o.dateOption.id}>
                    {o.yes} / {o.ifNeeded}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <div className="row between">
        <div className="legend small">
          {(['yes', 'if_needed', 'no', 'none'] as const).map((v) => (
            <span key={v}>
              <i className="av" data-v={v} aria-hidden="true">
                {SYMBOL[v]}
              </i>
              {WORD[v].charAt(0).toUpperCase() + WORD[v].slice(1)}
            </span>
          ))}
        </div>
        {canAnswer && (
          <div className="row">
            {!dirty && <span className="small muted">Tap your row to change your answers</span>}
            {dirty && (
              <button
                className="btn sm green"
                onClick={save}
                disabled={actions.setAvailability.isPending}
              >
                {actions.setAvailability.isPending ? 'Saving…' : 'Save my answers'}
              </button>
            )}
          </div>
        )}
      </div>
      {(actions.setAvailability.isError || removeOption.isError) && (
        <p className="hint error">
          {errorMessage(actions.setAvailability.error ?? removeOption.error)}
        </p>
      )}
    </section>
  );
}
