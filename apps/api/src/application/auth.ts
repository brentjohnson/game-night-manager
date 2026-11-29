/** Who the identity provider says the caller is, taken from a verified access token. */
export interface AuthIdentity {
  /** Provider subject, e.g. `google-oauth2|1234`. Stable per identity. */
  subject: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

/** The local user a request acts as, resolved from an AuthIdentity. */
export interface Actor {
  userId: string;
}

export type VerifyAccessToken = (token: string) => Promise<AuthIdentity>;
