/** Mirrors `Username.yaml` in the API spec, for instant feedback before submitting. */
export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function usernameProblem(value: string): string | null {
  const v = normalizeUsername(value);
  if (v.length === 0) return 'Pick a username.';
  if (v.length < 3) return 'At least 3 characters.';
  if (v.length > 20) return 'At most 20 characters.';
  if (!USERNAME_PATTERN.test(v)) return 'Use only letters, digits and underscores.';
  return null;
}
