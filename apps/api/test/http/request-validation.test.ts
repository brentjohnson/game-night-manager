import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { parse } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { specPath } from '../../src/http/app.js';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

/**
 * Guard: every operation with a JSON body must have it validated against the spec. A body
 * schema the route validator can't use (a bare `$ref` with siblings did this once) would let
 * anything through, so send an unexpected field everywhere and expect a 400 before any handler.
 */
type Operation = { operationId: string; requestBody?: { content?: Record<string, unknown> } };
const spec = parse(readFileSync(specPath, 'utf8')) as {
  paths: Record<string, Record<string, Operation>>;
};
const SOME_ID = '00000000-0000-7000-8000-000000000001';

const withBodies = Object.entries(spec.paths).flatMap(([path, item]) =>
  Object.entries(item).flatMap(([method, op]) =>
    op?.requestBody?.content ? [{ path, method: method.toUpperCase(), op }] : [],
  ),
);

let app: FastifyInstance;
let player: Player;
beforeAll(async () => {
  app = (await buildTestApp()).app;
  player = await signIn(app, 'validator');
});
afterAll(() => app.close());

describe('request body validation', () => {
  it('covers some operations', () => {
    expect(withBodies.length).toBeGreaterThan(15);
  });

  it.each(withBodies)('$method $path rejects unexpected fields', async ({ path, method, op }) => {
    const url = path.replace(/\{token\}/, 'ABCD-EFGH').replace(/\{[^}]+\}/g, SOME_ID);
    const json = Object.keys(op.requestBody!.content!).includes('application/json');
    const res = await player.request(method as 'POST', url, {
      body: { __unexpected: true },
      headers: json ? {} : { 'content-type': 'application/merge-patch+json' },
    });
    expectResponse(res, op.operationId, 400, 'VALIDATION_FAILED');
  });
});
