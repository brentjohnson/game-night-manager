import { NotFoundError } from '../errors.js';

export const inviteNotFound = () => new NotFoundError('INVITE_NOT_FOUND', 'Invite not found.');
