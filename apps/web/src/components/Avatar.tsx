import type { PublicUser } from '@gnm/api-client';

const COLORS = ['c-red', 'c-blue', 'c-yellow', 'c-green', 'c-purple', 'c-orange'];

/** A player token: their initial on a color picked stably from their ID. */
export function Avatar({
  user,
  small,
}: {
  user: Pick<PublicUser, 'id' | 'displayName'>;
  small?: boolean;
}) {
  let hash = 0;
  for (const ch of user.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const color = COLORS[hash % COLORS.length];
  return (
    <span className={`tok ${small ? 'sm' : ''} ${color}`} aria-hidden="true">
      {user.displayName.charAt(0).toUpperCase()}
    </span>
  );
}
