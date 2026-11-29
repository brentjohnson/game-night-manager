import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCreateGroup } from '../api/groups';
import { errorMessage } from '../errors';

export function NewGroup() {
  const create = useCreateGroup();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState(false);
  const nameProblem = touched && name.trim().length === 0 ? 'Give the group a name.' : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (name.trim().length === 0) return;
    create.mutate(
      { name: name.trim(), description: description.trim() || null },
      { onSuccess: (group) => navigate(`/groups/${group.id}`) },
    );
  }

  return (
    <div className="narrow stack" style={{ gap: 20 }}>
      <div className="stack">
        <Link to="/" className="small muted">
          ← Home
        </Link>
        <h1>New group</h1>
        <p className="muted">You'll be the owner. Invite people once it's set up.</p>
      </div>
      <form className="tile stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="group-name">Name</label>
          <input
            id="group-name"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={!!nameProblem}
            aria-describedby="group-name-hint"
            placeholder="Friday Crew"
          />
          <span id="group-name-hint" className={nameProblem ? 'hint error' : 'hint'}>
            {nameProblem ?? 'Up to 60 characters.'}
          </span>
        </div>
        <div className="field">
          <label htmlFor="group-description">
            Description <span className="muted">(optional)</span>
          </label>
          <textarea
            id="group-description"
            value={description}
            maxLength={500}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Every other Friday, rotating houses."
          />
        </div>
        {create.isError && <p className="hint error">{errorMessage(create.error)}</p>}
        <button className="btn big" type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create group'}
        </button>
      </form>
    </div>
  );
}
