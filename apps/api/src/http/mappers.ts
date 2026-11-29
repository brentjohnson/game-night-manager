import type { User } from '../domain/user/user.js';
import type { Schemas } from './openapi-types.js';

export function toUserDto(user: User): Schemas['User'] {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    timeZone: user.timeZone,
    bggUsername: user.bggUsername,
    needsOnboarding: user.needsOnboarding,
    createdAt: user.createdAt.toISOString(),
  };
}
