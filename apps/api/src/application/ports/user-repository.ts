import type { User } from '../../domain/user/user.js';
import type { Tx } from './unit-of-work.js';

/** Thrown by `create` when the identity is already linked to a user (a concurrent first login). */
export class IdentityAlreadyLinkedError extends Error {}

/** Thrown by `save` when another user already has the username. */
export class UsernameTakenError extends Error {}

export interface UserRepository {
  findById(tx: Tx, id: string): Promise<User | null>;
  findByIdentity(tx: Tx, subject: string): Promise<User | null>;
  isUsernameTaken(tx: Tx, username: string, exceptUserId: string): Promise<boolean>;
  /** Insert a new user and link it to an identity-provider subject. */
  create(tx: Tx, user: User, subject: string): Promise<void>;
  save(tx: Tx, user: User): Promise<void>;
}
