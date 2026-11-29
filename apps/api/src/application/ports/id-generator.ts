export interface IdGenerator {
  /** A new time-sortable UUIDv7. */
  newId(): string;
}
