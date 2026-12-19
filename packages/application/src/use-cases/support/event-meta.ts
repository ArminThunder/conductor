import type { EventMeta } from '@conductor/domain';

import type { IdPort } from '../../ports/id';

export interface Instant {
  readonly date: Date;
  readonly iso: string;
}

export function eventMeta(ids: IdPort, aggregateId: string, occurredAt: string): EventMeta {
  return { id: ids.newId(), aggregateId, occurredAt };
}
