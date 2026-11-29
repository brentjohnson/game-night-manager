/** Generates and hashes join-link secrets. Hashes are what gets stored (BR-8). */
export interface SecretTokens {
  /** A long random URL-safe token for `/join/{token}`. */
  newToken(): string;
  /** A short human-friendly code, formatted `XXXX-XXXX`. */
  newCode(): string;
  /** Canonical form of a typed code (uppercase, no separators), or null if it can't be one. */
  normalizeCode(input: string): string | null;
  hash(secret: string): string;
}
