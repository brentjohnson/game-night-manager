import { ApiError } from '@gnm/api-client';

/** Friendlier wording for API error codes users can hit through normal use. */
const MESSAGES: Record<string, string> = {
  USER_NOT_FOUND: 'Nobody has that exact username or email. Check the spelling.',
  ALREADY_MEMBER: 'They are already in this group.',
  INVITE_ALREADY_PENDING: 'They already have an invite waiting.',
  INVITE_NOT_PENDING: 'That invite has already been answered.',
  INVITE_NOT_FOUND: 'That invite no longer exists.',
  JOIN_LINK_NOT_FOUND: "That link or code doesn't match any group. Check it and try again.",
  JOIN_LINK_EXPIRED: 'This join link has expired. Ask for a new one.',
  JOIN_LINK_EXHAUSTED: 'This join link has been used up. Ask for a new one.',
  JOIN_LINK_REVOKED: 'This join link was turned off. Ask for a new one.',
  OWNER_CANNOT_LEAVE: 'Hand ownership to someone else before leaving.',
  PRECONDITION_FAILED:
    'Someone else changed this group while you were editing. Reload and try again.',
  GROUP_CHANGED: 'Someone else changed this group at the same moment. Try again.',
  INSUFFICIENT_GROUP_ROLE: "Your role in this group doesn't allow that.",
  GROUP_NOT_FOUND: "That group doesn't exist, or you're not in it.",
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return (error.code && MESSAGES[error.code]) || error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.code : undefined;
}
