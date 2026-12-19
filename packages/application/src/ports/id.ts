/** Identifier generator (UUID/ULID strings validated by domain value objects). */
export interface IdPort {
  newId(): string;
}
