import type { DomainEvent } from '@conductor/domain';

import type { EventBusPort } from '../../ports/event-bus';
import type { UnitOfWorkPort } from '../../ports/unit-of-work';
import { type Result } from '../../result';
import type { ApplicationError } from '../../errors';

export interface MutationDeps {
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
}

/**
 * Runs a mutation inside the unit of work and publishes collected domain events only after
 * a successful commit. A failed unit of work never reaches the event bus.
 */
export async function executeWithEvents<T>(
  deps: MutationDeps,
  work: (events: DomainEvent[]) => Promise<Result<T, ApplicationError>>,
): Promise<Result<T, ApplicationError>> {
  const events: DomainEvent[] = [];
  const committed = await deps.uow.run(() => work(events));
  if (!committed.ok) return committed;
  if (events.length === 0) return committed;
  const published = await deps.eventBus.publish(events);
  if (!published.ok) return published;
  return committed;
}
