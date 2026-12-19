import type { ClaimId, PhaseId, PhaseStatus } from '@conductor/domain';
import { describe, expect, it } from 'vitest';

import {
  AbandonStaleClaim,
  internalError,
  type AbandonStaleClaimCommand,
  type AbandonStaleClaimOutput,
  type ApplicationError,
  type ApplicationErrorCode,
  type Result,
} from '../src/index';
import {
  CLAIM_ID,
  DEVELOPER_ID,
  NOW_ISO,
  PHASE_ID,
  PHASE_ID_2,
  createTestContext,
  makeLease,
  makePhase,
  mutationDeps,
  seedClaimWithLease,
  seedPhase,
  seedProject,
  type TestContext,
} from './support/fixtures';

const EXPIRED_CLAIMED_AT = '2026-12-19T09:00:00.000Z';
const EXPIRED_LEASE_ISO = '2026-12-19T09:15:00.000Z';
const MISSING_PHASE_ID = '00000000-0000-4000-8000-000000000399' as PhaseId;
const SECOND_CLAIM_ID = '00000000-0000-4000-8000-000000000402' as ClaimId;

function expectErrorCode(result: Result<unknown, ApplicationError>, code: ApplicationErrorCode): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

function expectErrorField(result: Result<unknown, ApplicationError>, field: string): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toMatchObject({ field });
}

function abandonUseCase(ctx: TestContext): AbandonStaleClaim {
  return new AbandonStaleClaim({
    phases: ctx.phases,
    claims: ctx.claims,
    lease: ctx.lease,
    ...mutationDeps(ctx),
  });
}

function expiredOverrides() {
  return {
    claimedAt: EXPIRED_CLAIMED_AT,
    leaseExpiresAt: EXPIRED_LEASE_ISO,
  };
}

function expiredLeaseOverrides() {
  return {
    acquiredAt: new Date(EXPIRED_CLAIMED_AT),
    expiresAt: new Date(EXPIRED_LEASE_ISO),
  };
}

function seedExpiredClaim(ctx: TestContext, phaseStatus: PhaseStatus = 'claimed'): void {
  seedProject(ctx);
  seedPhase(ctx, makePhase({ status: phaseStatus }));
  seedClaimWithLease(ctx, expiredOverrides(), expiredLeaseOverrides());
}

function seedSeededLease(ctx: TestContext, claimId: ClaimId, phaseId: PhaseId): void {
  ctx.lease.seed(
    makeLease({
      claimId,
      phaseId,
      acquiredAt: new Date(EXPIRED_CLAIMED_AT),
      expiresAt: new Date(EXPIRED_LEASE_ISO),
    }),
  );
}

describe('AbandonStaleClaim', () => {
  it('rejects unexpected command properties and invalid clocks', async () => {
    const ctx = createTestContext();
    const unexpectedCommand = { batchSize: 10 } as unknown as AbandonStaleClaimCommand;
    const unexpected = await abandonUseCase(ctx).execute(unexpectedCommand);
    expectErrorField(unexpected, 'batchSize');

    ctx.clock.invalidate();
    expectErrorCode(await abandonUseCase(ctx).execute({}), 'internal_error');
  });

  it('returns an empty result when sweep fails or nothing expired', async () => {
    const ctx = createTestContext();
    expect(await abandonUseCase(ctx).execute({})).toEqual({
      ok: true,
      value: { abandoned: [] },
    });

    ctx.lease.failNext('sweepExpired', internalError('lease down'));
    expect(await abandonUseCase(ctx).execute({})).toEqual({
      ok: false,
      error: internalError('lease down'),
    });
  });

  it('abandons expired claims for claimed and in-progress phases', async () => {
    const ctx = createTestContext();
    seedProject(ctx);
    seedPhase(ctx, makePhase({ status: 'claimed', order: 0 }));
    seedPhase(ctx, makePhase({ id: PHASE_ID_2, status: 'in_progress', order: 1 }));
    seedClaimWithLease(ctx, expiredOverrides(), expiredLeaseOverrides());
    seedClaimWithLease(
      ctx,
      { id: SECOND_CLAIM_ID, phaseId: PHASE_ID_2, ...expiredOverrides() },
      expiredLeaseOverrides(),
    );

    const result = await abandonUseCase(ctx).execute({});

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const abandoned: AbandonStaleClaimOutput = result.value;
    expect(abandoned.abandoned).toEqual([
      {
        phaseId: PHASE_ID,
        claimId: CLAIM_ID,
        developerId: DEVELOPER_ID,
        abandonedAt: NOW_ISO,
      },
      {
        phaseId: PHASE_ID_2,
        claimId: SECOND_CLAIM_ID,
        developerId: DEVELOPER_ID,
        abandonedAt: NOW_ISO,
      },
    ]);
    for (const phase of ctx.phases.all()) {
      expect(phase).toMatchObject({ status: 'abandoned', version: 2, updatedAt: NOW_ISO });
    }
    for (const claim of ctx.claims.all()) {
      expect(claim).toMatchObject({
        status: 'expired',
        releasedAt: NOW_ISO,
        version: 2,
      });
    }
    expect(ctx.lease.all()).toHaveLength(0);
    expect(ctx.audit.entries).toHaveLength(2);
    for (const entry of ctx.audit.entries) {
      expect(entry).toMatchObject({
        actorId: null,
        action: 'phase.abandoned',
        entityType: 'phase',
        occurredAt: NOW_ISO,
        metadata: { developerId: DEVELOPER_ID },
      });
    }
    expect(ctx.audit.entries.map((entry) => entry.entityId)).toEqual([PHASE_ID, PHASE_ID_2]);
    expect(ctx.events.batches).toHaveLength(2);
    const events = ctx.events.all();
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.type)).toEqual(['phase.abandoned', 'phase.abandoned']);
    expect(events[0]?.payload).toEqual({
      phaseId: PHASE_ID,
      claimId: CLAIM_ID,
      developerId: DEVELOPER_ID,
    });
    expect(events[1]?.payload).toEqual({
      phaseId: PHASE_ID_2,
      claimId: SECOND_CLAIM_ID,
      developerId: DEVELOPER_ID,
    });
  });

  it('skips leases whose phase is missing, non-abandonable or has no active claim', async () => {
    const ctx = createTestContext();
    seedProject(ctx);
    seedPhase(ctx, makePhase({ status: 'done', order: 0 }));
    seedPhase(ctx, makePhase({ id: PHASE_ID_2, status: 'claimed', order: 1 }));
    const missingClaimLeaseId = '00000000-0000-4000-8000-000000000403' as ClaimId;
    const doneLeaseId = '00000000-0000-4000-8000-000000000404' as ClaimId;
    const noClaimLeaseId = '00000000-0000-4000-8000-000000000405' as ClaimId;
    seedSeededLease(ctx, missingClaimLeaseId, MISSING_PHASE_ID);
    seedSeededLease(ctx, doneLeaseId, PHASE_ID);
    seedSeededLease(ctx, noClaimLeaseId, PHASE_ID_2);

    const result = await abandonUseCase(ctx).execute({});

    expect(result).toEqual({ ok: true, value: { abandoned: [] } });
    expect(ctx.phases.all().map((phase) => phase.status)).toEqual(['done', 'claimed']);
    expect(ctx.claims.all()).toHaveLength(0);
    expect(ctx.audit.entries).toHaveLength(0);
    expect(ctx.events.all()).toHaveLength(0);
    expect(ctx.lease.all()).toHaveLength(0);
  });

  it('propagates sweep and lookup failures', async () => {
    const sweepFailure = createTestContext();
    sweepFailure.lease.failNext('sweepExpired', internalError('lease down'));
    expect(await abandonUseCase(sweepFailure).execute({})).toEqual({
      ok: false,
      error: internalError('lease down'),
    });

    const phaseFailure = createTestContext();
    seedSeededLease(phaseFailure, '00000000-0000-4000-8000-000000000406' as ClaimId, PHASE_ID);
    phaseFailure.phases.failNext('findById', internalError('phase db down'));
    expect(await abandonUseCase(phaseFailure).execute({})).toEqual({
      ok: false,
      error: internalError('phase db down'),
    });

    const claimFailure = createTestContext();
    seedProject(claimFailure);
    seedPhase(claimFailure, makePhase({ status: 'claimed' }));
    seedSeededLease(claimFailure, '00000000-0000-4000-8000-000000000407' as ClaimId, PHASE_ID);
    claimFailure.claims.failNext('findActiveByPhaseId', internalError('claim db down'));
    expect(await abandonUseCase(claimFailure).execute({})).toEqual({
      ok: false,
      error: internalError('claim db down'),
    });
  });

  it('rolls back persistence and audit failures and propagates publish failures', async () => {
    const claimFailure = createTestContext();
    seedExpiredClaim(claimFailure);
    claimFailure.claims.failNext('update', internalError('claim store down'));
    expect(await abandonUseCase(claimFailure).execute({})).toEqual({
      ok: false,
      error: internalError('claim store down'),
    });
    expect(claimFailure.phases.all()[0]?.status).toBe('claimed');
    expect(claimFailure.claims.all()[0]?.status).toBe('active');
    expect(claimFailure.audit.entries).toHaveLength(0);
    expect(claimFailure.events.all()).toHaveLength(0);

    const phaseFailure = createTestContext();
    seedExpiredClaim(phaseFailure);
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(await abandonUseCase(phaseFailure).execute({})).toEqual({
      ok: false,
      error: internalError('phase store down'),
    });
    expect(phaseFailure.phases.all()[0]?.status).toBe('claimed');
    expect(phaseFailure.claims.all()[0]?.status).toBe('active');
    expect(phaseFailure.audit.entries).toHaveLength(0);
    expect(phaseFailure.events.all()).toHaveLength(0);

    const auditFailure = createTestContext();
    seedExpiredClaim(auditFailure);
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(await abandonUseCase(auditFailure).execute({})).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(auditFailure.phases.all()[0]?.status).toBe('claimed');
    expect(auditFailure.claims.all()[0]?.status).toBe('active');
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);

    const publishFailure = createTestContext();
    seedExpiredClaim(publishFailure);
    publishFailure.events.failNext(internalError('broker down'));
    expect(await abandonUseCase(publishFailure).execute({})).toEqual({
      ok: false,
      error: internalError('broker down'),
    });
    expect(publishFailure.phases.all()[0]?.status).toBe('abandoned');
    expect(publishFailure.claims.all()[0]?.status).toBe('expired');
    expect(publishFailure.audit.entries).toHaveLength(1);
    expect(publishFailure.events.all()).toHaveLength(0);
  });
});
