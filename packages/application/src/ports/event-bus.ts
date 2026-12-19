import type { DomainEvent } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';

/** Publishes committed domain events in order. Called only after a unit of work succeeds. */
export interface EventBusPort {
  publish(events: readonly DomainEvent[]): Promise<Result<void, ApplicationError>>;
}
