import { describe, expect, it } from 'vitest';

import { DOMAIN_EVENT_TYPES, DomainEventEnvelopeSchema, PhaseApprovedEventSchema } from '../src/event';
import { eventFixture, eventFixtures, expectParses, expectRejects, ids, timestamps } from './fixtures';

describe('domain event contracts', () => {
  it('parses every versioned event type in the discriminated union', () => {
    expect(eventFixtures).toHaveLength(DOMAIN_EVENT_TYPES.length);
    for (const fixture of eventFixtures) {
      expect(expectParses(DomainEventEnvelopeSchema, fixture)).toEqual(fixture);
    }
    expect(new Set(eventFixtures.map((event) => String(event.type)))).toEqual(new Set(DOMAIN_EVENT_TYPES));
  });

  it('rejects unknown event types and schema versions', () => {
    expectRejects(DomainEventEnvelopeSchema, { ...eventFixtures[0], type: 'phase.unknown' });
    expectRejects(DomainEventEnvelopeSchema, { ...eventFixtures[0], schemaVersion: 2 });
  });

  it('rejects unknown envelope and payload keys', () => {
    expectRejects(DomainEventEnvelopeSchema, { ...eventFixtures[0], extra: true });
    expectRejects(DomainEventEnvelopeSchema, {
      ...eventFixtures[0],
      payload: { managerId: ids.manager, title: 'Conductor', visibility: 'public', extra: true },
    });
  });

  it('validates event payload fields and nested bounds', () => {
    expectRejects(DomainEventEnvelopeSchema, {
      ...eventFixtures[0],
      payload: { managerId: 'bad', title: 'Conductor', visibility: 'public' },
    });
    expectRejects(PhaseApprovedEventSchema, {
      id: ids.event,
      type: 'phase.approved',
      schemaVersion: 1,
      aggregateId: ids.phase,
      occurredAt: timestamps.createdAt,
      payload: { phaseId: ids.phase, managerId: ids.manager, comment: 'x'.repeat(501) },
    });
    expectRejects(DomainEventEnvelopeSchema, {
      ...eventFixtures[1],
      payload: { phaseIds: [] },
    });
    const approved = eventFixture('phase.approved', { phaseId: ids.phase, managerId: ids.manager });
    expect(expectParses(PhaseApprovedEventSchema, approved)).toEqual(approved);
  });
});
