import type { Role } from '@conductor/domain';

import type { Actor } from '../../dto/actor';
import type { ClockPort } from '../../ports/clock';
import type { Instant } from './event-meta';
import { forbidden, internalError, type ApplicationError } from '../../errors';
import { err, ok, type Result } from '../../result';

export function currentInstant(clock: ClockPort): Result<Instant, ApplicationError> {
  const date = clock.now();
  if (Number.isNaN(date.getTime())) {
    return err(internalError('Clock returned an invalid date'));
  }
  return ok({ date, iso: date.toISOString() });
}

export function requireRole(actor: Actor, role: Role, message: string): Result<void, ApplicationError> {
  if (actor.role !== role) return err(forbidden(message));
  return ok(undefined);
}
