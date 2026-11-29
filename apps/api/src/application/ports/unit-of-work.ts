/**
 * An opaque transaction handle. Repositories receive it so that several writes in one
 * use case commit or roll back together. Only infrastructure knows what it really is.
 */
export type Tx = { readonly __brand: 'Tx' };

export interface UnitOfWork {
  run<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}
