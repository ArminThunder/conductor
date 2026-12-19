import type { UserId } from '@conductor/domain';
import type { Role } from '@conductor/domain';

/** Authenticated principal supplied by the HTTP/auth adapter. */
export interface Actor {
  readonly id: UserId;
  readonly role: Role;
}
