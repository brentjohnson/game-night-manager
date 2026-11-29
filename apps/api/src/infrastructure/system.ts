import { uuidv7 } from 'uuidv7';
import type { Clock } from '../application/ports/clock.js';
import type { IdGenerator } from '../application/ports/id-generator.js';

export const systemClock: Clock = { now: () => new Date() };

export const uuidV7Generator: IdGenerator = { newId: () => uuidv7() };
