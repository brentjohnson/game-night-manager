import type { Group } from '@gnm/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { keys, useDeleteGroup, useUpdateGroup } from '../../api/groups';
import { errorCode, errorMessage } from '../../errors';

/** Edit name and description (owner and admins), and delete the group (owner). */
export function SettingsPanel({ group, etag }: { group: Group; etag: string | null }) {
  const update = useUpdateGroup(group.id);
  const del = useDeleteGroup(group.id);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [saved, setSaved] = useState(false);

  const dirty = name.trim() !== group.name || (description.trim() || null) !== group.description;

  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    if (name.trim().length === 0) return;
    // If-Match: if someone else saved in the meantime, the API answers 412 instead of
    // silently overwriting their change.
    update.mutate(
      { patch: { name: name.trim(), description: description.trim() || null }, etag },
      {
        onSuccess: () => {
          setSaved(true);
          return qc.invalidateQueries({ queryKey: keys.group(group.id), exact: true });
        },
      },
    );
  }

  function reload() {
    update.reset();
    void qc.invalidateQueries({ queryKey: keys.group(group.id), exact: true });
  }

  function remove() {
    const ok = window.confirm(
      `Delete ${group.name}? It disappears for every member. This can't be undone from the app.`,
    );
    if (ok) del.mutate(undefined, { onSuccess: () => navigate('/') });
  }

  return (
    <section className="tile stack">
      <h2>Group settings</h2>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="settings-name">Name</label>
          <input
            id="settings-name"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={name.trim().length === 0}
          />
        </div>
        <div className="field">
          <label htmlFor="settings-description">Description</label>
          <textarea
            id="settings-description"
            value={description}
            maxLength={500}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        {update.isError && (
          <div className="row">
            <p className="hint error">{errorMessage(update.error)}</p>
            {errorCode(update.error) === 'PRECONDITION_FAILED' && (
              <button type="button" className="btn sm alt" onClick={reload}>
                Reload
              </button>
            )}
          </div>
        )}
        {saved && !dirty && (
          <p className="hint" role="status">
            Saved.
          </p>
        )}
        <div>
          <button className="btn sm" type="submit" disabled={!dirty || update.isPending}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>

      {group.myRole === 'owner' && (
        <div className="stack danger-zone">
          <span className="label">Danger zone</span>
          {del.isError && <p className="hint error">{errorMessage(del.error)}</p>}
          <div>
            <button className="btn sm alt danger" disabled={del.isPending} onClick={remove}>
              Delete group
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
