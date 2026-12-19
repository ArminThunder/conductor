import type { DomainEvent } from '@conductor/domain';
import { describe, expect, it } from 'vitest';

import {
  ClaimPhase,
  HeartbeatClaim,
  ReleaseClaim,
  StartPhase,
  forbidden,
  internalError,
  type ApplicationError,
  type ApplicationErrorCode,
  type Result,
} from '../src/index';
import {
  CLAIM_ID,
  DEVELOPER,
  DEVELOPER_ID,
  LATER_ISO,
  LEASE_ISO,
  MANAGER,
  NOW_ISO,
  OTHER_DEVELOPER,
  PHASE_ID,
  PHASE_ID_2,
  createTestContext,
  makeClaim,
  makePhase,
  mutationDeps,
  seedBasics,
  seedClaimWithLease,
  type TestContext,
} from './support/fixtures';

function expectErrorCode(result: Result<unknown, ApplicationError>, code: ApplicationErrorCode): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

function expectErrorField(result: Result<unknown, ApplicationError>, field: string): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toMatchObject({ field });
}

function claimPhase(ctx: TestContext, leaseDurationMs?: number): ClaimPhase {
  return new ClaimPhase({
    phases: ctx.phases,
    claims: ctx.claims,
    lease: ctx.lease,
    ...mutationDeps(ctx),
    ...(leaseDurationMs === undefined ? {} : { leaseDurationMs }),
  });
}

function heartbeatClaim(ctx: TestContext, leaseDurationMs?: number): HeartbeatClaim {
  return new HeartbeatClaim({
    phases: ctx.phases,
    claims: ctx.claims,
    lease: ctx.lease,
    ...mutationDeps(ctx),
    ...(leaseDurationMs === undefined ? {} : { leaseDurationMs }),
  });
}

function releaseClaim(ctx: TestContext): ReleaseClaim {
  return new ReleaseClaim({
    phases: ctx.phases,
    claims: ctx.claims,
    lease: ctx.lease,
    ...mutationDeps(ctx),
  });
}

function startPhase(ctx: TestContext): StartPhase {
  return new StartPhase({ phases: ctx.phases, claims: ctx.claims, ...mutationDeps(ctx) });
}

function firstEvent(ctx: TestContext): DomainEvent {
  const event = ctx.events.all()[0];
  if (event === undefined) throw new Error('expected a domain event');
  return event;
}

describe('ClaimPhase', () => {
  it('claims a published phase, persists the claim, audits and emits phase.claimed', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'published' });

    const result = await claimPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const claimId = ctx.ids.generated[0];
    expect(result.value.leaseExpiresAt).toBe(LEASE_ISO);
    expect(result.value.phase.status).toBe('claimed');
    expect(result.value.phase.version).toBe(2);
    expect(result.value.phase.updatedAt).toBe(NOW_ISO);
    expect(result.value.claim).toMatchObject({
      id: claimId,
      phaseId: PHASE_ID,
      developerId: DEVELOPER_ID,
      claimedAt: NOW_ISO,
      leaseExpiresAt: LEASE_ISO,
      status: 'active',
      version: 1,
    });
    expect(ctx.claims.all()).toEqual([result.value.claim]);
    expect(ctx.phases.all()[0]?.status).toBe('claimed');
    expect(ctx.lease.all()).toHaveLength(1);
    expect(ctx.lease.all()[0]?.claimId).toBe(claimId);
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: DEVELOPER_ID,
      action: 'phase.claimed',
      entityType: 'phase',
      entityId: PHASE_ID,
      occurredAt: NOW_ISO,
      metadata: { claimId, developerId: DEVELOPER_ID, leaseExpiresAt: LEASE_ISO },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.claimed');
    expect(event.aggregateId).toBe(PHASE_ID);
    expect(event.occurredAt).toBe(NOW_ISO);
    expect(event.payload).toEqual({
      phaseId: PHASE_ID,
      claimId,
      developerId: DEVELOPER_ID,
      leaseExpiresAt: LEASE_ISO,
    });
  });

  it('honors a custom lease duration and lets abandoned phases be reclaimed', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'published' });
    const result = await claimPhase(ctx, 60_000).execute({ actor: DEVELOPER, phaseId: PHASE_ID });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.leaseExpiresAt).toBe('2026-12-19T10:01:00.000Z');
      expect(result.value.claim.leaseExpiresAt).toBe('2026-12-19T10:01:00.000Z');
    }

    const ctx2 = createTestContext();
    seedBasics(ctx2, { status: 'abandoned' });
    const reclaimed = await claimPhase(ctx2).execute({ actor: DEVELOPER, phaseId: PHASE_ID });
    expect(reclaimed.ok).toBe(true);
    if (reclaimed.ok) expect(reclaimed.value.phase.status).toBe('claimed');
  });

  it('rejects invalid input, roles, clocks, lease durations and missing phases', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'published' });
    expectErrorField(await claimPhase(ctx).execute({ actor: DEVELOPER, phaseId: 'not-an-id' }), 'phaseId');
    expect(await claimPhase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only developers can claim phases'),
    });
    expectErrorField(
      await claimPhase(ctx, 0).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'leaseDurationMs',
    );
    ctx.clock.invalidate();
    expectErrorCode(await claimPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID }), 'internal_error');

    const ctx2 = createTestContext();
    expectErrorCode(await claimPhase(ctx2).execute({ actor: DEVELOPER, phaseId: PHASE_ID }), 'not_found');
  });

  it('enforces phase status, dependencies and existing claims', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    const invalid = await claimPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'claimed', command: 'Claim' });

    const ctx2 = createTestContext();
    const dependency = makePhase({
      id: PHASE_ID_2,
      status: 'published',
      dependsOn: [],
      order: 1,
    });
    const dependent = makePhase({
      status: 'published',
      dependsOn: [PHASE_ID_2],
      order: 0,
    });
    ctx2.phases.seed(dependency, dependent);
    const blocked = await claimPhase(ctx2).execute({ actor: DEVELOPER, phaseId: PHASE_ID });
    expectErrorCode(blocked, 'dependency_not_ready');
    if (!blocked.ok) expect(blocked.error).toMatchObject({ unresolved: [PHASE_ID_2] });

    const ctx3 = createTestContext();
    seedBasics(ctx3, { status: 'published' });
    const active = makeClaim();
    ctx3.claims.seed(active);
    const conflict = await claimPhase(ctx3).execute({ actor: DEVELOPER, phaseId: PHASE_ID });
    expectErrorCode(conflict, 'claim_conflict');
    if (!conflict.ok) expect(conflict.error).toMatchObject({ phaseId: PHASE_ID });

    const ctx4 = createTestContext();
    seedBasics(ctx4, { status: 'published' });
    ctx4.claims.seed(makeClaim());
    ctx4.clock.set(LEASE_ISO);
    const expired = await claimPhase(ctx4).execute({ actor: DEVELOPER, phaseId: PHASE_ID });
    expectErrorCode(expired, 'lease_expired');
    if (!expired.ok) expect(expired.error).toMatchObject({ leaseExpiresAt: LEASE_ISO });
  });

  it('propagates lookup and lease acquisition failures', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'published' });
    ctx.phases.failNext('listByProject', internalError('db down'));
    expect(await claimPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('db down'),
    });

    const ctx2 = createTestContext();
    seedBasics(ctx2, { status: 'published' });
    ctx2.claims.failNext('findActiveByPhaseId', internalError('claims down'));
    expect(await claimPhase(ctx2).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claims down'),
    });

    const ctx3 = createTestContext();
    seedBasics(ctx3, { status: 'published' });
    ctx3.lease.failNext('acquire', internalError('lease down'));
    expect(await claimPhase(ctx3).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('lease down'),
    });
    expect(ctx3.lease.all()).toHaveLength(0);
    expect(ctx3.claims.all()).toHaveLength(0);
    expect(ctx3.audit.entries).toHaveLength(0);
    expect(ctx3.events.all()).toHaveLength(0);
  });

  it('compensates the lease and rolls back persistence failures', async () => {
    const createFailure = createTestContext();
    seedBasics(createFailure, { status: 'published' });
    createFailure.claims.failNext('create', internalError('claim store down'));
    expect(await claimPhase(createFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claim store down'),
    });
    expect(createFailure.lease.all()).toHaveLength(0);
    expect(createFailure.phases.all()[0]?.status).toBe('published');
    expect(createFailure.audit.entries).toHaveLength(0);
    expect(createFailure.events.all()).toHaveLength(0);

    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'published' });
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(await claimPhase(phaseFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('phase store down'),
    });
    expect(phaseFailure.claims.all()).toHaveLength(0);
    expect(phaseFailure.lease.all()).toHaveLength(0);
    expect(phaseFailure.phases.all()[0]?.status).toBe('published');

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'published' });
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(await claimPhase(auditFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(auditFailure.claims.all()).toHaveLength(0);
    expect(auditFailure.phases.all()[0]?.status).toBe('published');
    expect(auditFailure.lease.all()).toHaveLength(0);
  });

  it('releases the lease when claim creation is invalid and ignores compensation errors', async () => {
    const invalidLease = createTestContext();
    seedBasics(invalidLease, { status: 'published' });
    invalidLease.lease.forceNextAcquireExpiry(new Date(NOW_ISO));
    const invalid = await claimPhase(invalidLease).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
    });
    expectErrorField(invalid, 'leaseExpiresAt');
    expect(invalidLease.lease.all()).toHaveLength(0);
    expect(invalidLease.claims.all()).toHaveLength(0);

    const releaseFails = createTestContext();
    seedBasics(releaseFails, { status: 'published' });
    releaseFails.claims.failNext('create', internalError('claim store down'));
    releaseFails.lease.failNext('release', forbidden('cannot release'));
    expect(await claimPhase(releaseFails).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claim store down'),
    });
    expect(releaseFails.lease.all()).toHaveLength(1);
  });

  it('keeps the lease when publishing the event fails after commit', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'published' });
    ctx.events.failNext(internalError('broker down'));
    expect(await claimPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('broker down'),
    });
    expect(ctx.claims.all()).toHaveLength(1);
    expect(ctx.lease.all()).toHaveLength(1);
  });
});

describe('HeartbeatClaim', () => {
  it('renews the lease, records the heartbeat, audits and emits an event', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    ctx.clock.set(LATER_ISO);

    const result = await heartbeatClaim(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.leaseExpiresAt).toBe('2026-12-19T10:20:00.000Z');
    expect(result.value.phase.status).toBe('claimed');
    expect(result.value.claim).toMatchObject({
      id: CLAIM_ID,
      status: 'active',
      lastHeartbeatAt: LATER_ISO,
      leaseExpiresAt: '2026-12-19T10:20:00.000Z',
      version: 2,
    });
    expect(ctx.claims.all()[0]?.leaseExpiresAt).toBe('2026-12-19T10:20:00.000Z');
    expect(ctx.lease.all()[0]?.expiresAt.toISOString()).toBe('2026-12-19T10:20:00.000Z');
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: DEVELOPER_ID,
      action: 'claim.heartbeat_recorded',
      entityType: 'claim',
      entityId: CLAIM_ID,
      metadata: { phaseId: PHASE_ID, leaseExpiresAt: '2026-12-19T10:20:00.000Z' },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('claim.heartbeat_recorded');
    expect(event.aggregateId).toBe(PHASE_ID);
    expect(event.payload).toEqual({
      phaseId: PHASE_ID,
      claimId: CLAIM_ID,
      developerId: DEVELOPER_ID,
      leaseExpiresAt: '2026-12-19T10:20:00.000Z',
    });
  });

  it('honors a custom lease duration', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    const result = await heartbeatClaim(ctx, 60_000).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.leaseExpiresAt).toBe('2026-12-19T10:01:00.000Z');
  });

  it('rejects invalid input, roles, clocks, durations and missing records', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    expectErrorField(await heartbeatClaim(ctx).execute({ actor: DEVELOPER, phaseId: 'bad' }), 'phaseId');
    expect(await heartbeatClaim(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only developers can heartbeat claims'),
    });
    expectErrorField(
      await heartbeatClaim(ctx, 0).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'leaseDurationMs',
    );
    ctx.clock.invalidate();
    expectErrorCode(
      await heartbeatClaim(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'internal_error',
    );

    const missing = createTestContext();
    expectErrorCode(
      await heartbeatClaim(missing).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'not_found',
    );

    const noClaim = createTestContext();
    seedBasics(noClaim, { status: 'claimed' });
    expectErrorCode(
      await heartbeatClaim(noClaim).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'lease_expired',
    );
  });

  it('enforces claim ownership and lease expiry', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    expect(await heartbeatClaim(ctx).execute({ actor: OTHER_DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only the claim owner can act on this claim'),
    });

    ctx.clock.set(LEASE_ISO);
    const expired = await heartbeatClaim(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID });
    expectErrorCode(expired, 'lease_expired');
    if (!expired.ok) expect(expired.error).toMatchObject({ leaseExpiresAt: LEASE_ISO });
  });

  it('propagates lookup, renewal and persistence failures with rollback', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    ctx.claims.failNext('findActiveByPhaseId', internalError('claims down'));
    expect(await heartbeatClaim(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claims down'),
    });

    const renewFailure = createTestContext();
    seedBasics(renewFailure, { status: 'claimed' });
    seedClaimWithLease(renewFailure);
    renewFailure.lease.failNext('renew', internalError('lease down'));
    expect(await heartbeatClaim(renewFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('lease down'),
    });

    const invalidExpiry = createTestContext();
    seedBasics(invalidExpiry, { status: 'claimed' });
    seedClaimWithLease(invalidExpiry);
    invalidExpiry.lease.forceNextRenewExpiry(new Date(NOW_ISO));
    const invalid = await heartbeatClaim(invalidExpiry).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
    });
    expectErrorField(invalid, 'leaseExpiresAt');

    const claimFailure = createTestContext();
    seedBasics(claimFailure, { status: 'claimed' });
    seedClaimWithLease(claimFailure);
    claimFailure.claims.failNext('update', internalError('claim store down'));
    expect(await heartbeatClaim(claimFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claim store down'),
    });
    expect(claimFailure.claims.all()[0]?.version).toBe(1);
    expect(claimFailure.events.all()).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'claimed' });
    seedClaimWithLease(auditFailure);
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(await heartbeatClaim(auditFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(auditFailure.claims.all()[0]?.version).toBe(1);
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);
  });
});

describe('ReleaseClaim', () => {
  it('releases the claim and phase, removes the lease, audits and emits phase.released', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);

    const result = await releaseClaim(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase).toMatchObject({
      status: 'abandoned',
      version: 2,
      updatedAt: NOW_ISO,
    });
    expect(result.value.claim).toMatchObject({
      id: CLAIM_ID,
      status: 'released',
      releasedAt: NOW_ISO,
      version: 2,
    });
    expect(ctx.lease.all()).toHaveLength(0);
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: DEVELOPER_ID,
      action: 'phase.released',
      entityType: 'phase',
      entityId: PHASE_ID,
      metadata: { claimId: CLAIM_ID, developerId: DEVELOPER_ID },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.released');
    expect(event.payload).toEqual({
      phaseId: PHASE_ID,
      claimId: CLAIM_ID,
      developerId: DEVELOPER_ID,
    });
  });

  it('rejects invalid input, roles, clocks, missing phases and missing claims', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    expectErrorField(await releaseClaim(ctx).execute({ actor: DEVELOPER, phaseId: 'bad' }), 'phaseId');
    expect(await releaseClaim(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only developers can release claims'),
    });
    ctx.clock.invalidate();
    expectErrorCode(
      await releaseClaim(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'internal_error',
    );

    const missing = createTestContext();
    expectErrorCode(
      await releaseClaim(missing).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'not_found',
    );

    const noClaim = createTestContext();
    seedBasics(noClaim, { status: 'claimed' });
    expectErrorCode(
      await releaseClaim(noClaim).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'lease_expired',
    );
  });

  it('enforces ownership, expiry and the state machine', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    expect(await releaseClaim(ctx).execute({ actor: OTHER_DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only the claim owner can act on this claim'),
    });
    ctx.clock.set(LEASE_ISO);
    expectErrorCode(
      await releaseClaim(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'lease_expired',
    );

    const invalidState = createTestContext();
    seedBasics(invalidState, { status: 'published' });
    seedClaimWithLease(invalidState);
    const invalid = await releaseClaim(invalidState).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
    });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'published', command: 'Release' });
  });

  it('rolls back when claim, phase, audit or lease release fails', async () => {
    const claimFailure = createTestContext();
    seedBasics(claimFailure, { status: 'claimed' });
    seedClaimWithLease(claimFailure);
    claimFailure.claims.failNext('update', internalError('claim store down'));
    expect(await releaseClaim(claimFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claim store down'),
    });
    expect(claimFailure.phases.all()[0]?.status).toBe('claimed');
    expect(claimFailure.audit.entries).toHaveLength(0);

    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'claimed' });
    seedClaimWithLease(phaseFailure);
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(await releaseClaim(phaseFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('phase store down'),
    });
    expect(phaseFailure.claims.all()[0]?.status).toBe('active');
    expect(phaseFailure.audit.entries).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'claimed' });
    seedClaimWithLease(auditFailure);
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(await releaseClaim(auditFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(auditFailure.claims.all()[0]?.status).toBe('active');
    expect(auditFailure.phases.all()[0]?.status).toBe('claimed');
    expect(auditFailure.events.all()).toHaveLength(0);

    const leaseFailure = createTestContext();
    seedBasics(leaseFailure, { status: 'claimed' });
    seedClaimWithLease(leaseFailure);
    leaseFailure.lease.failNext('release', internalError('lease down'));
    expect(await releaseClaim(leaseFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('lease down'),
    });
    expect(leaseFailure.claims.all()[0]?.status).toBe('active');
    expect(leaseFailure.phases.all()[0]?.status).toBe('claimed');
    expect(leaseFailure.audit.entries).toHaveLength(0);
    expect(leaseFailure.events.all()).toHaveLength(0);
    expect(leaseFailure.lease.all()).toHaveLength(1);
  });
});

describe('StartPhase', () => {
  it('starts a claimed phase, audits and emits phase.started', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);

    const result = await startPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase).toMatchObject({
      status: 'in_progress',
      version: 2,
      updatedAt: NOW_ISO,
    });
    expect(ctx.phases.all()[0]?.status).toBe('in_progress');
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: DEVELOPER_ID,
      action: 'phase.started',
      entityType: 'phase',
      entityId: PHASE_ID,
      metadata: { developerId: DEVELOPER_ID },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.started');
    expect(event.payload).toEqual({ phaseId: PHASE_ID, developerId: DEVELOPER_ID });
    expect(ctx.claims.all()[0]).toEqual(makeClaim());
  });

  it('rejects invalid input, roles, clocks, missing phases and missing claims', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    expectErrorField(await startPhase(ctx).execute({ actor: DEVELOPER, phaseId: 'bad' }), 'phaseId');
    expect(await startPhase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only developers can start phases'),
    });
    ctx.clock.invalidate();
    expectErrorCode(await startPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID }), 'internal_error');

    const missing = createTestContext();
    expectErrorCode(await startPhase(missing).execute({ actor: DEVELOPER, phaseId: PHASE_ID }), 'not_found');

    const noClaim = createTestContext();
    seedBasics(noClaim, { status: 'claimed' });
    expectErrorCode(
      await startPhase(noClaim).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'lease_expired',
    );
  });

  it('enforces ownership, expiry and the state machine', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'claimed' });
    seedClaimWithLease(ctx);
    expect(await startPhase(ctx).execute({ actor: OTHER_DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only the claim owner can act on this claim'),
    });
    ctx.clock.set(LEASE_ISO);
    expectErrorCode(await startPhase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID }), 'lease_expired');

    const invalidState = createTestContext();
    seedBasics(invalidState, { status: 'published' });
    seedClaimWithLease(invalidState);
    const invalid = await startPhase(invalidState).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
    });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'published', command: 'Start' });
  });

  it('rolls back on phase and audit failures', async () => {
    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'claimed' });
    seedClaimWithLease(phaseFailure);
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(await startPhase(phaseFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('phase store down'),
    });
    expect(phaseFailure.phases.all()[0]?.status).toBe('claimed');
    expect(phaseFailure.audit.entries).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'claimed' });
    seedClaimWithLease(auditFailure);
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(await startPhase(auditFailure).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(auditFailure.phases.all()[0]?.status).toBe('claimed');
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);
  });
});
