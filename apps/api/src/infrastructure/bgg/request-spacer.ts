/** Thrown instead of queueing when too many BGG requests are already waiting. */
export class BggBusyError extends Error {
  override readonly name = 'BggBusyError';
  constructor() {
    super('Too many BoardGameGeek requests are waiting; skipping this one.');
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The process-wide BGG limiter (architecture §8.2): one request at a time, each starting at
 * least `minIntervalMs` after the previous one. Rather than build a long queue (whose callers
 * would have given up), it refuses once `maxWaiting` requests are waiting.
 */
export class RequestSpacer {
  private tail: Promise<void> = Promise.resolve();
  private lastStart = Number.NEGATIVE_INFINITY;
  private waiting = 0;

  constructor(
    private readonly minIntervalMs: number,
    private readonly maxWaiting: number,
    private readonly now: () => number = Date.now,
  ) {}

  schedule<T>(task: () => Promise<T>): Promise<T> {
    if (this.waiting >= this.maxWaiting) return Promise.reject(new BggBusyError());
    this.waiting++;
    const run = this.tail.then(async () => {
      const wait = this.lastStart + this.minIntervalMs - this.now();
      if (wait > 0) await sleep(wait);
      this.lastStart = this.now();
      this.waiting--;
      return task();
    });
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
