import type { CreatedJoinLink, JoinLink } from '@gnm/api-client';
import { useState, type FormEvent } from 'react';
import { useCreateJoinLink, useJoinLinks, useRevokeJoinLink } from '../../api/groups';
import { errorMessage } from '../../errors';

const EXPIRY_OPTIONS = [
  { label: '1 day', days: 1 },
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: 'Never', days: 0 },
];

const statusText: Record<JoinLink['status'], string> = {
  active: 'Active',
  expired: 'Expired',
  exhausted: 'Used up',
  revoked: 'Turned off',
};

export const joinUrl = (token: string) => `${window.location.origin}/join/${token}`;

function usage(link: JoinLink) {
  const used = link.maxUses ? `used ${link.useCount} of ${link.maxUses}` : `used ${link.useCount}×`;
  const expires = link.expiresAt
    ? `expires ${new Date(link.expiresAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`
    : 'never expires';
  return `${expires} · ${used}`;
}

/**
 * Join links and codes. Their secrets are stored hashed (BR-8), so a link's URL and code
 * can be shown only right after it's created. To share again, make a new one.
 */
export function JoinLinksPanel({ groupId }: { groupId: string }) {
  const links = useJoinLinks(groupId, true);
  const create = useCreateJoinLink(groupId);
  const revoke = useRevokeJoinLink(groupId);
  const [days, setDays] = useState(7);
  const [maxUses, setMaxUses] = useState('');
  const [fresh, setFresh] = useState<CreatedJoinLink | null>(null);
  const [copied, setCopied] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const uses = maxUses.trim() ? Number(maxUses) : null;
    create.mutate(
      {
        expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : null,
        maxUses: uses,
      },
      {
        onSuccess: (link) => {
          setFresh(link);
          setCopied(false);
        },
      },
    );
  }

  async function copy(link: CreatedJoinLink) {
    try {
      await navigator.clipboard.writeText(joinUrl(link.token));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const active = links.data?.filter((l) => l.status === 'active') ?? [];

  return (
    <section className="tile stack">
      <h2>Join link</h2>

      {fresh && (
        <div className="notice stack" style={{ gap: 8 }} role="status">
          <span className="label">Share this now: it won't be shown again</span>
          <div className="row">
            <span className="join-code">{fresh.code}</span>
            <button className="btn sm alt" onClick={() => copy(fresh)}>
              {copied ? 'Copied!' : 'Copy link'}
            </button>
          </div>
          <p className="small muted break">{joinUrl(fresh.token)}</p>
          <p className="small muted">
            People can open the link, or enter the code under "Join with a code".
          </p>
        </div>
      )}

      <form className="stack" style={{ gap: 10 }} onSubmit={submit}>
        <div className="row">
          <div className="field">
            <label htmlFor="link-expiry">Expires after</label>
            <select id="link-expiry" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.days} value={o.days}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="link-uses">Max uses</label>
            <input
              id="link-uses"
              type="number"
              min={1}
              max={1000}
              inputMode="numeric"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              placeholder="No limit"
              className="short"
            />
          </div>
        </div>
        {create.isError && <p className="hint error">{errorMessage(create.error)}</p>}
        <div>
          <button className="btn sm" type="submit" disabled={create.isPending}>
            {active.length > 0 ? 'New link' : 'Create link'}
          </button>
        </div>
      </form>

      {active.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="label">Working links</span>
          {active.map((link) => (
            <div key={link.id} className="row between">
              <span className="small">
                {statusText[link.status]} · {usage(link)}
              </span>
              <button
                className="btn sm alt danger"
                disabled={revoke.isPending}
                onClick={() => {
                  if (fresh?.id === link.id) setFresh(null);
                  revoke.mutate(link.id);
                }}
              >
                Turn off
              </button>
            </div>
          ))}
          {revoke.isError && <p className="hint error">{errorMessage(revoke.error)}</p>}
        </div>
      )}
    </section>
  );
}
