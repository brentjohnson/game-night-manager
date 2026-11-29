import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';

let app: FastifyInstance;

beforeEach(async () => {
  app = (await buildTestApp()).app;
  app.get('/test/whoami', async (request) => ({ ip: request.ip, protocol: request.protocol }));
});
afterEach(() => app.close());

const whoami = async (remoteAddress: string, headers: Record<string, string>) =>
  (await app.inject({ method: 'GET', url: '/test/whoami', remoteAddress, headers })).json<{
    ip: string;
    protocol: string;
  }>();

describe('behind the reverse proxy', () => {
  it.each(['172.18.0.5', '10.0.0.7', '127.0.0.1', '::1'])(
    'believes forwarding headers from %s (Caddy, an ingress, Vite)',
    async (proxy) => {
      expect(
        await whoami(proxy, { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' }),
      ).toEqual({ ip: '203.0.113.9', protocol: 'https' });
    },
  );

  it('ignores them from a public address, so the IP cannot be spoofed', async () => {
    expect(
      await whoami('198.51.100.20', {
        'x-forwarded-for': '203.0.113.9',
        'x-forwarded-proto': 'https',
      }),
    ).toEqual({ ip: '198.51.100.20', protocol: 'http' });
  });

  it('takes the address the proxy saw, not ones the client added in front', async () => {
    expect(await whoami('172.18.0.5', { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' })).toMatchObject(
      { ip: '203.0.113.9' },
    );
  });
});
