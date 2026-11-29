import { describe, expect, it } from 'vitest';
import { InMemoryGroupRepository } from '../../../test/support/in-memory.js';
import { Group } from '../../domain/group/group.js';
import type { Tx } from '../ports/unit-of-work.js';
import { saveGroup } from './shared.js';

const tx = {} as Tx;
const now = new Date('2026-11-28T20:00:00Z');

async function twoCopies() {
  const groups = new InMemoryGroupRepository();
  await groups.create(tx, Group.create({ id: 'g1', name: 'Crew', ownerId: 'riley', now }));
  const a = (await groups.findById(tx, 'g1'))!;
  const b = (await groups.findById(tx, 'g1'))!;
  a.edit({ name: 'A' }, now);
  await saveGroup(groups, tx, a);
  b.edit({ name: 'B' }, now);
  return { groups, b };
}

describe('saveGroup', () => {
  it('turns a lost race into 409 GROUP_CHANGED when no If-Match was sent', async () => {
    const { groups, b } = await twoCopies();
    await expect(saveGroup(groups, tx, b)).rejects.toMatchObject({ code: 'GROUP_CHANGED' });
  });

  it('turns a lost race into 412 PRECONDITION_FAILED when If-Match was sent', async () => {
    const { groups, b } = await twoCopies();
    await expect(saveGroup(groups, tx, b, { expectedVersion: 0 })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
  });
});
