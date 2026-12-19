import { describe, expect, it } from 'vitest';

import {
  createClaimHeartbeatRecordedEvent,
  createDomainEvent,
  createGiftSentEvent,
  createPhaseAbandonedEvent,
  createPhaseApprovedEvent,
  createPhaseBlockedEvent,
  createPhaseClaimedEvent,
  createPhasePublishedEvent,
  createPhaseReleasedEvent,
  createPhaseRejectedEvent,
  createPhaseStartedEvent,
  createPhaseSubmittedEvent,
  createPhaseUnblockedEvent,
  createProjectCreatedEvent,
  createSparksTransferredEvent,
  createXpAwardedEvent,
  EVENT_SCHEMA_VERSION,
  type ClaimId,
  type GiftId,
  type PhaseId,
  type SparkAmount,
  type UserId,
  type XpAmount,
} from '../src/index';

const OCCURRED = '2026-12-19T10:00:00.000Z';
const EVENT_ID = '00000000-0000-4000-8000-000000000090';
const AGGREGATE_ID = '00000000-0000-4000-8000-000000000091';
const USER_A = '00000000-0000-4000-8000-000000000001' as UserId;
const USER_B = '00000000-0000-4000-8000-000000000002' as UserId;
const PHASE_A = '00000000-0000-4000-8000-000000000003' as PhaseId;
const PHASE_B = '00000000-0000-4000-8000-000000000004' as PhaseId;
const CLAIM_A = '00000000-0000-4000-8000-000000000005' as ClaimId;
const GIFT_A = '00000000-0000-4000-8000-000000000006' as GiftId;
const META = { id: EVENT_ID, aggregateId: AGGREGATE_ID, occurredAt: OCCURRED };

describe('domain event envelope', () => {
  it('creates frozen envelopes with schema version 1', () => {
    const event = createDomainEvent('project.created', META, { ok: true });
    expect(EVENT_SCHEMA_VERSION).toBe(1);
    expect(event).toEqual({
      id: EVENT_ID,
      type: 'project.created',
      schemaVersion: 1,
      aggregateId: AGGREGATE_ID,
      occurredAt: OCCURRED,
      payload: { ok: true },
    });
    expect(Object.isFrozen(event)).toBe(true);
    expect(Object.isFrozen(event.payload)).toBe(true);
  });
});

describe('project and phase events', () => {
  it('creates project.created', () => {
    const event = createProjectCreatedEvent(META, {
      managerId: USER_A,
      title: 'Conductor',
      visibility: 'public',
    });
    expect(event.type).toBe('project.created');
    expect(event.payload).toEqual({ managerId: USER_A, title: 'Conductor', visibility: 'public' });
    expect(Object.isFrozen(event.payload)).toBe(true);
  });

  it('creates phase.published with a frozen copied phase id array', () => {
    const phaseIds = [PHASE_A, PHASE_B];
    const event = createPhasePublishedEvent(META, { phaseIds });
    phaseIds.push(PHASE_A);
    expect(event.type).toBe('phase.published');
    expect(event.schemaVersion).toBe(1);
    expect(event.aggregateId).toBe(AGGREGATE_ID);
    expect(event.payload).toEqual({ phaseIds: [PHASE_A, PHASE_B] });
    expect(Object.isFrozen(event.payload.phaseIds)).toBe(true);
    expect(Object.isFrozen(event.payload)).toBe(true);
  });

  it('creates claim/phase lifecycle events', () => {
    const claimed = createPhaseClaimedEvent(META, {
      phaseId: PHASE_A,
      claimId: CLAIM_A,
      developerId: USER_A,
      leaseExpiresAt: OCCURRED,
    });
    expect(claimed.type).toBe('phase.claimed');

    const heartbeat = createClaimHeartbeatRecordedEvent(META, {
      phaseId: PHASE_A,
      claimId: CLAIM_A,
      developerId: USER_A,
      leaseExpiresAt: OCCURRED,
    });
    expect(heartbeat.type).toBe('claim.heartbeat_recorded');

    const started = createPhaseStartedEvent(META, { phaseId: PHASE_A, developerId: USER_A });
    expect(started.type).toBe('phase.started');

    const submitted = createPhaseSubmittedEvent(META, {
      phaseId: PHASE_A,
      developerId: USER_A,
      summary: 'Done',
      branch: 'phase/P1-domain-core',
      prUrl: 'https://github.com/example/repo/pull/1',
    });
    expect(submitted.type).toBe('phase.submitted');
    expect(submitted.payload.branch).toBe('phase/P1-domain-core');

    const approved = createPhaseApprovedEvent(META, {
      phaseId: PHASE_A,
      managerId: USER_B,
      comment: 'Looks good',
    });
    expect(approved.type).toBe('phase.approved');
    expect(approved.payload).toEqual({
      phaseId: PHASE_A,
      managerId: USER_B,
      comment: 'Looks good',
    });
    const approvedSilently = createPhaseApprovedEvent(META, {
      phaseId: PHASE_A,
      managerId: USER_B,
    });
    expect('comment' in approvedSilently.payload).toBe(false);

    const rejected = createPhaseRejectedEvent(META, {
      phaseId: PHASE_A,
      managerId: USER_B,
      reason: 'Missing tests',
    });
    expect(rejected.type).toBe('phase.rejected');

    const blocked = createPhaseBlockedEvent(META, {
      phaseId: PHASE_A,
      actorId: USER_A,
      reason: 'Waiting on API keys',
    });
    expect(blocked.type).toBe('phase.blocked');

    const unblocked = createPhaseUnblockedEvent(META, { phaseId: PHASE_A, actorId: USER_A });
    expect(unblocked.type).toBe('phase.unblocked');

    const released = createPhaseReleasedEvent(META, {
      phaseId: PHASE_A,
      claimId: CLAIM_A,
      developerId: USER_A,
    });
    expect(released.type).toBe('phase.released');

    const abandoned = createPhaseAbandonedEvent(META, {
      phaseId: PHASE_A,
      claimId: CLAIM_A,
      developerId: USER_A,
    });
    expect(abandoned.type).toBe('phase.abandoned');

    for (const event of [
      claimed,
      heartbeat,
      started,
      submitted,
      approved,
      rejected,
      blocked,
      unblocked,
      released,
      abandoned,
    ]) {
      expect(event.schemaVersion).toBe(1);
      expect(event.aggregateId).toBe(AGGREGATE_ID);
      expect(event.occurredAt).toBe(OCCURRED);
      expect(Object.isFrozen(event)).toBe(true);
      expect(Object.isFrozen(event.payload)).toBe(true);
    }
  });
});

describe('gamification events', () => {
  it('creates gift.sent', () => {
    const event = createGiftSentEvent(META, {
      giftId: GIFT_A,
      senderId: USER_A,
      recipientId: USER_B,
      kind: 'coffee_break',
      sparkCost: 15 as SparkAmount,
    });
    expect(event.type).toBe('gift.sent');
    expect(event.payload.kind).toBe('coffee_break');
  });

  it('creates xp.awarded with and without a source id', () => {
    const event = createXpAwardedEvent(META, {
      userId: USER_A,
      amount: 50 as XpAmount,
      reason: 'Phase approved',
      sourceId: PHASE_A,
    });
    expect(event.type).toBe('xp.awarded');
    expect(event.payload.sourceId).toBe(PHASE_A);
    const withoutSource = createXpAwardedEvent(META, {
      userId: USER_A,
      amount: 0 as XpAmount,
      reason: 'Manual adjustment',
    });
    expect('sourceId' in withoutSource.payload).toBe(false);
  });

  it('creates sparks.transferred', () => {
    const event = createSparksTransferredEvent(META, {
      fromUserId: USER_A,
      toUserId: USER_B,
      amount: 5 as SparkAmount,
      reason: 'Tip',
    });
    expect(event.type).toBe('sparks.transferred');
    expect(event.payload.fromUserId).toBe(USER_A);
    expect(event.payload.toUserId).toBe(USER_B);
  });
});
