import type { Tx, UnitOfWork } from '../../application/ports/unit-of-work.js';
import type { Database } from './client.js';

export type DbTx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Repositories cast the opaque Tx back to a Drizzle transaction with this helper. */
export function asDbTx(tx: Tx): DbTx {
  return tx as unknown as DbTx;
}

export class DrizzleUnitOfWork implements UnitOfWork {
  constructor(private readonly db: Database) {}

  run<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(tx as unknown as Tx));
  }
}
