export const EVENT_SCHEMA_VERSION = 1 as const;

export interface EventMeta {
  readonly id: string;
  readonly aggregateId: string;
  readonly occurredAt: string;
}

export interface DomainEventEnvelope<TType extends string, TPayload> {
  readonly id: string;
  readonly type: TType;
  readonly schemaVersion: typeof EVENT_SCHEMA_VERSION;
  readonly aggregateId: string;
  readonly occurredAt: string;
  readonly payload: TPayload;
}

export function createDomainEvent<TType extends string, TPayload>(
  type: TType,
  meta: EventMeta,
  payload: TPayload,
): DomainEventEnvelope<TType, TPayload> {
  return Object.freeze({
    id: meta.id,
    type,
    schemaVersion: EVENT_SCHEMA_VERSION,
    aggregateId: meta.aggregateId,
    occurredAt: meta.occurredAt,
    payload: Object.freeze(payload),
  });
}
