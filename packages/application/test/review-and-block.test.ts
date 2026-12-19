import type { DomainEvent } from '@conductor/domain';
import { describe, expect, it } from 'vitest';

import {
  ApprovePhase,
  BlockPhase,
  RejectPhase,
  SubmitForReview,
  UnblockPhase,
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
  LEASE_ISO,
  MANAGER,
  MANAGER_ID,
  NOW_ISO,
  OTHER_DEVELOPER,
  OTHER_MANAGER,
  PHASE_ID,
  PROJECT_ID,
  createTestContext,
  makePhase,
  mutationDeps,
  seedBasics,
  seedClaimWithLease,
  seedPhase,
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

function firstEvent(ctx: TestContext): DomainEvent {
  const event = ctx.events.all()[0];
  if (event === undefined) throw new Error('expected a domain event');
  return event;
}

function submitUseCase(ctx: TestContext): SubmitForReview {
  return new SubmitForReview({
    phases: ctx.phases,
    claims: ctx.claims,
    ...mutationDeps(ctx),
  });
}

function approveUseCase(ctx: TestContext): ApprovePhase {
  return new ApprovePhase({
    projects: ctx.projects,
    phases: ctx.phases,
    claims: ctx.claims,
    ...mutationDeps(ctx),
  });
}

function rejectUseCase(ctx: TestContext): RejectPhase {
  return new RejectPhase({
    projects: ctx.projects,
    phases: ctx.phases,
    ...mutationDeps(ctx),
  });
}

function blockUseCase(ctx: TestContext): BlockPhase {
  return new BlockPhase({
    projects: ctx.projects,
    phases: ctx.phases,
    claims: ctx.claims,
    ...mutationDeps(ctx),
  });
}

function unblockUseCase(ctx: TestContext): UnblockPhase {
  return new UnblockPhase({
    projects: ctx.projects,
    phases: ctx.phases,
    claims: ctx.claims,
    ...mutationDeps(ctx),
  });
}

const SUBMISSION = {
  summary: '  Implemented the domain layer  ',
  branch: 'phase/P1-domain-core',
  prUrl: 'https://github.com/example/conductor/pull/1',
};

describe('SubmitForReview', () => {
  it('submits an in-progress phase, audits and emits phase.submitted', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_progress' });
    seedClaimWithLease(ctx);

    const result = await submitUseCase(ctx).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
      ...SUBMISSION,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase).toMatchObject({
      status: 'in_review',
      version: 2,
      updatedAt: NOW_ISO,
    });
    expect(ctx.claims.all()[0]).toMatchObject({ status: 'active', version: 1 });
    expect(ctx.lease.all()[0]?.expiresAt.toISOString()).toBe(LEASE_ISO);
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: DEVELOPER_ID,
      action: 'phase.submitted',
      entityType: 'phase',
      entityId: PHASE_ID,
      metadata: { branch: SUBMISSION.branch, prUrl: SUBMISSION.prUrl },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.submitted');
    expect(event.payload).toEqual({
      phaseId: PHASE_ID,
      developerId: DEVELOPER_ID,
      summary: 'Implemented the domain layer',
      branch: SUBMISSION.branch,
      prUrl: SUBMISSION.prUrl,
    });
  });

  it('rejects invalid input, roles, clocks and submissions', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_progress' });
    seedClaimWithLease(ctx);
    expectErrorField(
      await submitUseCase(ctx).execute({ actor: DEVELOPER, phaseId: 'bad', ...SUBMISSION }),
      'phaseId',
    );
    expect(await submitUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID, ...SUBMISSION })).toEqual({
      ok: false,
      error: forbidden('Only developers can submit phases for review'),
    });
    ctx.clock.invalidate();
    expectErrorCode(
      await submitUseCase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID, ...SUBMISSION }),
      'internal_error',
    );

    const invalid = createTestContext();
    seedBasics(invalid, { status: 'in_progress' });
    seedClaimWithLease(invalid);
    expectErrorField(
      await submitUseCase(invalid).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        ...SUBMISSION,
        summary: '   ',
      }),
      'summary',
    );
    expectErrorField(
      await submitUseCase(invalid).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        ...SUBMISSION,
        branch: 'feature/nope',
      }),
      'branch',
    );
    expectErrorField(
      await submitUseCase(invalid).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        ...SUBMISSION,
        prUrl: 'ftp://example.com/pr/1',
      }),
      'prUrl',
    );
  });

  it('enforces phase existence, claim ownership, lease expiry and phase state', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_progress' });
    expectErrorCode(
      await submitUseCase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID, ...SUBMISSION }),
      'lease_expired',
    );

    const missing = createTestContext();
    expectErrorCode(
      await submitUseCase(missing).execute({ actor: DEVELOPER, phaseId: PHASE_ID, ...SUBMISSION }),
      'not_found',
    );

    const ctx2 = createTestContext();
    seedBasics(ctx2, { status: 'in_progress' });
    seedClaimWithLease(ctx2);
    expect(
      await submitUseCase(ctx2).execute({
        actor: OTHER_DEVELOPER,
        phaseId: PHASE_ID,
        ...SUBMISSION,
      }),
    ).toEqual({ ok: false, error: forbidden('Only the claim owner can act on this claim') });
    ctx2.clock.set(LEASE_ISO);
    const expired = await submitUseCase(ctx2).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
      ...SUBMISSION,
    });
    expectErrorCode(expired, 'lease_expired');
    if (!expired.ok) expect(expired.error).toMatchObject({ leaseExpiresAt: LEASE_ISO });

    const ctx3 = createTestContext();
    seedBasics(ctx3, { status: 'claimed' });
    seedClaimWithLease(ctx3);
    const invalid = await submitUseCase(ctx3).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
      ...SUBMISSION,
    });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'claimed', command: 'Submit' });
  });

  it('rolls back on phase and audit failures', async () => {
    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'in_progress' });
    seedClaimWithLease(phaseFailure);
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(
      await submitUseCase(phaseFailure).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        ...SUBMISSION,
      }),
    ).toEqual({ ok: false, error: internalError('phase store down') });
    expect(phaseFailure.phases.all()[0]?.status).toBe('in_progress');
    expect(phaseFailure.audit.entries).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'in_progress' });
    seedClaimWithLease(auditFailure);
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(
      await submitUseCase(auditFailure).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        ...SUBMISSION,
      }),
    ).toEqual({ ok: false, error: internalError('audit down') });
    expect(auditFailure.phases.all()[0]?.status).toBe('in_progress');
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);
  });
});

describe('ApprovePhase', () => {
  it('approves a reviewed phase, completes the active claim and records a comment', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_review' });
    seedClaimWithLease(ctx);

    const result = await approveUseCase(ctx).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
      comment: '  LGTM  ',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase).toMatchObject({ status: 'done', version: 2 });
    expect(result.value.claim).toMatchObject({
      id: CLAIM_ID,
      status: 'completed',
      releasedAt: NOW_ISO,
      version: 2,
    });
    expect(ctx.claims.all()[0]?.status).toBe('completed');
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: MANAGER_ID,
      action: 'phase.approved',
      entityType: 'phase',
      entityId: PHASE_ID,
      metadata: { projectId: PROJECT_ID, comment: 'LGTM' },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.approved');
    expect(event.payload).toEqual({
      phaseId: PHASE_ID,
      managerId: MANAGER_ID,
      comment: 'LGTM',
    });
  });

  it('approves without an active claim or comment', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_review' });

    const result = await approveUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase.status).toBe('done');
    expect('claim' in result.value).toBe(false);
    expect(ctx.claims.all()).toHaveLength(0);
    expect(ctx.audit.entries[0]?.metadata).toEqual({ projectId: PROJECT_ID });
    const event = firstEvent(ctx);
    expect(event.payload).toEqual({ phaseId: PHASE_ID, managerId: MANAGER_ID });

    const whitespace = createTestContext();
    seedBasics(whitespace, { status: 'in_review' });
    const normalized = await approveUseCase(whitespace).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
      comment: '   ',
    });
    expect(normalized.ok).toBe(true);
    expect(whitespace.audit.entries[0]?.metadata).toEqual({ projectId: PROJECT_ID });
    expect(whitespace.events.all()[0]?.payload).toEqual({
      phaseId: PHASE_ID,
      managerId: MANAGER_ID,
    });
  });

  it('rejects invalid input, authorization, comments and phase state', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_review' });
    expectErrorField(await approveUseCase(ctx).execute({ actor: MANAGER, phaseId: 'bad' }), 'phaseId');
    expect(await approveUseCase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only managers can manage projects'),
    });
    expect(await approveUseCase(ctx).execute({ actor: OTHER_MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only the project owner can manage this project'),
    });
    expectErrorField(
      await approveUseCase(ctx).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        comment: 'x'.repeat(501),
      }),
      'comment',
    );
    ctx.clock.invalidate();
    expectErrorCode(
      await approveUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID }),
      'internal_error',
    );

    const missingPhase = createTestContext();
    expectErrorCode(
      await approveUseCase(missingPhase).execute({ actor: MANAGER, phaseId: PHASE_ID }),
      'not_found',
    );

    const missingProject = createTestContext();
    seedPhase(missingProject, makePhase({ status: 'in_review' }));
    expectErrorCode(
      await approveUseCase(missingProject).execute({ actor: MANAGER, phaseId: PHASE_ID }),
      'not_found',
    );

    const wrongState = createTestContext();
    seedBasics(wrongState, { status: 'in_progress' });
    const invalid = await approveUseCase(wrongState).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
    });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'in_progress', command: 'Approve' });
  });

  it('rolls back on claim lookup, claim update, phase update and audit failures', async () => {
    const lookupFailure = createTestContext();
    seedBasics(lookupFailure, { status: 'in_review' });
    lookupFailure.claims.failNext('findActiveByPhaseId', internalError('claims down'));
    expect(await approveUseCase(lookupFailure).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claims down'),
    });

    const claimFailure = createTestContext();
    seedBasics(claimFailure, { status: 'in_review' });
    seedClaimWithLease(claimFailure);
    claimFailure.claims.failNext('update', internalError('claim store down'));
    expect(await approveUseCase(claimFailure).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('claim store down'),
    });
    expect(claimFailure.phases.all()[0]?.status).toBe('in_review');
    expect(claimFailure.claims.all()[0]?.status).toBe('active');
    expect(claimFailure.audit.entries).toHaveLength(0);

    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'in_review' });
    seedClaimWithLease(phaseFailure);
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(await approveUseCase(phaseFailure).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('phase store down'),
    });
    expect(phaseFailure.phases.all()[0]?.status).toBe('in_review');
    expect(phaseFailure.claims.all()[0]?.status).toBe('active');
    expect(phaseFailure.audit.entries).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'in_review' });
    seedClaimWithLease(auditFailure);
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(await approveUseCase(auditFailure).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(auditFailure.phases.all()[0]?.status).toBe('in_review');
    expect(auditFailure.claims.all()[0]?.status).toBe('active');
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);
  });
});

describe('RejectPhase', () => {
  it('returns a reviewed phase to in progress, audits and emits phase.rejected', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_review' });
    seedClaimWithLease(ctx);

    const result = await rejectUseCase(ctx).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
      reason: '  Missing tests  ',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase).toMatchObject({
      status: 'in_progress',
      version: 2,
      updatedAt: NOW_ISO,
    });
    expect(ctx.claims.all()[0]?.status).toBe('active');
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: MANAGER_ID,
      action: 'phase.rejected',
      entityType: 'phase',
      entityId: PHASE_ID,
      metadata: { projectId: PROJECT_ID, reason: 'Missing tests' },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.rejected');
    expect(event.payload).toEqual({
      phaseId: PHASE_ID,
      managerId: MANAGER_ID,
      reason: 'Missing tests',
    });
  });

  it('rejects invalid input, authorization, reasons and phase state', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_review' });
    expectErrorField(
      await rejectUseCase(ctx).execute({ actor: MANAGER, phaseId: 'bad', reason: 'No' }),
      'phaseId',
    );
    expect(await rejectUseCase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID, reason: 'No' })).toEqual({
      ok: false,
      error: forbidden('Only managers can manage projects'),
    });
    expect(
      await rejectUseCase(ctx).execute({ actor: OTHER_MANAGER, phaseId: PHASE_ID, reason: 'No' }),
    ).toEqual({
      ok: false,
      error: forbidden('Only the project owner can manage this project'),
    });
    expectErrorField(
      await rejectUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID, reason: '   ' }),
      'reason',
    );
    expectErrorField(
      await rejectUseCase(ctx).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'x'.repeat(1001),
      }),
      'reason',
    );
    ctx.clock.invalidate();
    expectErrorCode(
      await rejectUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID, reason: 'No' }),
      'internal_error',
    );

    const missingPhase = createTestContext();
    expectErrorCode(
      await rejectUseCase(missingPhase).execute({ actor: MANAGER, phaseId: PHASE_ID, reason: 'No' }),
      'not_found',
    );

    const missingProject = createTestContext();
    seedPhase(missingProject, makePhase({ status: 'in_review' }));
    expectErrorCode(
      await rejectUseCase(missingProject).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
      'not_found',
    );

    const wrongState = createTestContext();
    seedBasics(wrongState, { status: 'in_progress' });
    const invalid = await rejectUseCase(wrongState).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
      reason: 'No',
    });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'in_progress', command: 'Reject' });
  });

  it('rolls back on phase and audit failures', async () => {
    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'in_review' });
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(
      await rejectUseCase(phaseFailure).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'Needs work',
      }),
    ).toEqual({ ok: false, error: internalError('phase store down') });
    expect(phaseFailure.phases.all()[0]?.status).toBe('in_review');
    expect(phaseFailure.audit.entries).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'in_review' });
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(
      await rejectUseCase(auditFailure).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'Needs work',
      }),
    ).toEqual({ ok: false, error: internalError('audit down') });
    expect(auditFailure.phases.all()[0]?.status).toBe('in_review');
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);
  });
});

describe('BlockPhase', () => {
  it('lets the project manager block a phase in progress', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_progress' });

    const result = await blockUseCase(ctx).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
      reason: '  Waiting on design  ',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase).toMatchObject({ status: 'blocked', version: 2 });
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: MANAGER_ID,
      action: 'phase.blocked',
      entityType: 'phase',
      entityId: PHASE_ID,
      metadata: { projectId: PROJECT_ID, reason: 'Waiting on design' },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.blocked');
    expect(event.payload).toEqual({
      phaseId: PHASE_ID,
      actorId: MANAGER_ID,
      reason: 'Waiting on design',
    });
  });

  it('lets the active claim owner block a phase', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_progress' });
    seedClaimWithLease(ctx);

    const result = await blockUseCase(ctx).execute({
      actor: DEVELOPER,
      phaseId: PHASE_ID,
      reason: 'Blocked on API',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.phase.status).toBe('blocked');
    expect(ctx.audit.entries[0]?.actorId).toBe(DEVELOPER_ID);
    expect(ctx.events.all()[0]?.payload).toEqual({
      phaseId: PHASE_ID,
      actorId: DEVELOPER_ID,
      reason: 'Blocked on API',
    });
  });

  it('rejects invalid input, authorization, reasons and phase state', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'in_progress' });
    expectErrorField(
      await blockUseCase(ctx).execute({ actor: MANAGER, phaseId: 'bad', reason: 'No' }),
      'phaseId',
    );
    expectErrorField(
      await blockUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID, reason: '   ' }),
      'reason',
    );
    expectErrorField(
      await blockUseCase(ctx).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'x'.repeat(1001),
      }),
      'reason',
    );
    expect(
      await blockUseCase(ctx).execute({ actor: OTHER_MANAGER, phaseId: PHASE_ID, reason: 'No' }),
    ).toEqual({
      ok: false,
      error: forbidden('Only the project owner can manage this project'),
    });
    expectErrorCode(
      await blockUseCase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID, reason: 'No' }),
      'lease_expired',
    );
    ctx.clock.invalidate();
    expectErrorCode(
      await blockUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID, reason: 'No' }),
      'internal_error',
    );

    const missingPhase = createTestContext();
    expectErrorCode(
      await blockUseCase(missingPhase).execute({ actor: MANAGER, phaseId: PHASE_ID, reason: 'No' }),
      'not_found',
    );

    const missingProject = createTestContext();
    seedPhase(missingProject, makePhase({ status: 'in_progress' }));
    expectErrorCode(
      await blockUseCase(missingProject).execute({ actor: MANAGER, phaseId: PHASE_ID, reason: 'No' }),
      'not_found',
    );

    const developerNoClaim = createTestContext();
    seedBasics(developerNoClaim, { status: 'in_progress' });
    expectErrorCode(
      await blockUseCase(developerNoClaim).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
      'lease_expired',
    );

    const developerWrongOwner = createTestContext();
    seedBasics(developerWrongOwner, { status: 'in_progress' });
    seedClaimWithLease(developerWrongOwner);
    expect(
      await blockUseCase(developerWrongOwner).execute({
        actor: OTHER_DEVELOPER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
    ).toEqual({ ok: false, error: forbidden('Only the claim owner can act on this claim') });

    const developerExpired = createTestContext();
    seedBasics(developerExpired, { status: 'in_progress' });
    seedClaimWithLease(developerExpired);
    developerExpired.clock.set(LEASE_ISO);
    expectErrorCode(
      await blockUseCase(developerExpired).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
      'lease_expired',
    );

    const wrongState = createTestContext();
    seedBasics(wrongState, { status: 'published' });
    const invalid = await blockUseCase(wrongState).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
      reason: 'No',
    });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'published', command: 'Block' });
  });

  it('propagates access lookup failures and rolls back write failures', async () => {
    const projectLookupFailure = createTestContext();
    seedBasics(projectLookupFailure, { status: 'in_progress' });
    projectLookupFailure.projects.failNext('findById', internalError('project db down'));
    expect(
      await blockUseCase(projectLookupFailure).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
    ).toEqual({ ok: false, error: internalError('project db down') });

    const claimLookupFailure = createTestContext();
    seedBasics(claimLookupFailure, { status: 'in_progress' });
    claimLookupFailure.claims.failNext('findActiveByPhaseId', internalError('claim db down'));
    expect(
      await blockUseCase(claimLookupFailure).execute({
        actor: DEVELOPER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
    ).toEqual({ ok: false, error: internalError('claim db down') });

    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'in_progress' });
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(
      await blockUseCase(phaseFailure).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
    ).toEqual({ ok: false, error: internalError('phase store down') });
    expect(phaseFailure.phases.all()[0]?.status).toBe('in_progress');
    expect(phaseFailure.audit.entries).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'in_progress' });
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(
      await blockUseCase(auditFailure).execute({
        actor: MANAGER,
        phaseId: PHASE_ID,
        reason: 'No',
      }),
    ).toEqual({ ok: false, error: internalError('audit down') });
    expect(auditFailure.phases.all()[0]?.status).toBe('in_progress');
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);
  });
});

describe('UnblockPhase', () => {
  it('lets the project manager unblock a blocked phase', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'blocked' });

    const result = await unblockUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phase).toMatchObject({ status: 'in_progress', version: 2 });
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: MANAGER_ID,
      action: 'phase.unblocked',
      entityType: 'phase',
      entityId: PHASE_ID,
      metadata: { projectId: PROJECT_ID },
    });
    const event = firstEvent(ctx);
    expect(event.type).toBe('phase.unblocked');
    expect(event.payload).toEqual({ phaseId: PHASE_ID, actorId: MANAGER_ID });
  });

  it('lets the active claim owner unblock a blocked phase', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'blocked' });
    seedClaimWithLease(ctx);

    const result = await unblockUseCase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.phase.status).toBe('in_progress');
    expect(ctx.events.all()[0]?.payload).toEqual({
      phaseId: PHASE_ID,
      actorId: DEVELOPER_ID,
    });
  });

  it('rejects invalid input, authorization and phase state', async () => {
    const ctx = createTestContext();
    seedBasics(ctx, { status: 'blocked' });
    expectErrorField(await unblockUseCase(ctx).execute({ actor: MANAGER, phaseId: 'bad' }), 'phaseId');
    expect(await unblockUseCase(ctx).execute({ actor: OTHER_MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: forbidden('Only the project owner can manage this project'),
    });
    expectErrorCode(
      await unblockUseCase(ctx).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'lease_expired',
    );
    ctx.clock.invalidate();
    expectErrorCode(
      await unblockUseCase(ctx).execute({ actor: MANAGER, phaseId: PHASE_ID }),
      'internal_error',
    );

    const missingPhase = createTestContext();
    expectErrorCode(
      await unblockUseCase(missingPhase).execute({ actor: MANAGER, phaseId: PHASE_ID }),
      'not_found',
    );

    const missingProject = createTestContext();
    seedPhase(missingProject, makePhase({ status: 'blocked' }));
    expectErrorCode(
      await unblockUseCase(missingProject).execute({ actor: MANAGER, phaseId: PHASE_ID }),
      'not_found',
    );

    const wrongOwner = createTestContext();
    seedBasics(wrongOwner, { status: 'blocked' });
    seedClaimWithLease(wrongOwner);
    expect(
      await unblockUseCase(wrongOwner).execute({
        actor: OTHER_DEVELOPER,
        phaseId: PHASE_ID,
      }),
    ).toEqual({ ok: false, error: forbidden('Only the claim owner can act on this claim') });

    const expired = createTestContext();
    seedBasics(expired, { status: 'blocked' });
    seedClaimWithLease(expired);
    expired.clock.set(LEASE_ISO);
    expectErrorCode(
      await unblockUseCase(expired).execute({ actor: DEVELOPER, phaseId: PHASE_ID }),
      'lease_expired',
    );

    const wrongState = createTestContext();
    seedBasics(wrongState, { status: 'in_progress' });
    const invalid = await unblockUseCase(wrongState).execute({
      actor: MANAGER,
      phaseId: PHASE_ID,
    });
    expectErrorCode(invalid, 'invalid_transition');
    if (!invalid.ok) expect(invalid.error).toMatchObject({ from: 'in_progress', command: 'Unblock' });
  });

  it('rolls back on phase and audit failures', async () => {
    const phaseFailure = createTestContext();
    seedBasics(phaseFailure, { status: 'blocked' });
    phaseFailure.phases.failNext('update', internalError('phase store down'));
    expect(await unblockUseCase(phaseFailure).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('phase store down'),
    });
    expect(phaseFailure.phases.all()[0]?.status).toBe('blocked');
    expect(phaseFailure.audit.entries).toHaveLength(0);

    const auditFailure = createTestContext();
    seedBasics(auditFailure, { status: 'blocked' });
    auditFailure.audit.failNext('append', internalError('audit down'));
    expect(await unblockUseCase(auditFailure).execute({ actor: MANAGER, phaseId: PHASE_ID })).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(auditFailure.phases.all()[0]?.status).toBe('blocked');
    expect(auditFailure.audit.entries).toHaveLength(0);
    expect(auditFailure.events.all()).toHaveLength(0);
  });
});
