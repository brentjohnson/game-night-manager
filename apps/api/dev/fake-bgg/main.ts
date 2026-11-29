import { startFakeBgg } from './server.js';

/** `pnpm bgg:fake`: run the fake BoardGameGeek API for local development. */
const port = Number(process.env.FAKE_BGG_PORT ?? 4100);
const bgg = await startFakeBgg({ port, host: '127.0.0.1' });

console.log(`Fake BoardGameGeek API on ${bgg.baseUrl}
Point the API at it in .env:

  BGG_BASE_URL=${bgg.baseUrl}
  BGG_API_TOKEN=fake
  BGG_MIN_INTERVAL_MS=200
`);

const stop = () => void bgg.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
