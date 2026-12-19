import type { DomainEvent } from '@conductor/domain';
import { describe, expect, it } from 'vitest';

import {
  claimConflict,
  err,
  forbidden,
  internalError,
  ok,
  validationFailed,
  type ApplicationError,
  type ApplicationErrorCode,
  type Result,
} from '../src/index';
import { appendAudit } from '../src/use-cases/support/audit';
import { loadUnresolvedDependencies } from '../src/use-cases/support/dependencies';
import { fromDomain } from '../src/use-cases/support/domain-result';
import { eventMeta } from '../src/use-cases/support/event-meta';
import { executeWithEvents } from '../src/use-cases/support/execute-with-events';
import { currentInstant, requireRole } from '../src/use-cases/support/instant';
import { DEFAULT_CLAIM_LEASE_MS, resolveLeaseDuration } from '../src/use-cases/support/lease';
import {
  requireClaimOwner,
  requireManagerOrClaimOwner,
  requireManagerOwnsPhase,
} from '../src/use-cases/support/phase-access';
import { parseTextField, parseWebUrl } from '../src/use-cases/support/validation';
import {
  loadActiveClaim,
  loadPhase,
  loadProject,
  requireDeveloper,
  requireManagerOwnsProject,
  transitionPhase,
  validateLeaseDuration,
} from '../src/use-cases/support/workflow';
import {
  DEVELOPER,
  DEVELOPER_ID,
  LEASE_ISO,
  MANAGER,
  NOW_ISO,
  OTHER_DEVELOPER,
  OTHER_MANAGER,
  OTHER_PROJECT_ID,
  PHASE_ID,
  PHASE_ID_2,
  PHASE_ID_3,
  createTestContext,
  makeClaim,
  makePhase,
  makeProject,
  seedBasics,
  seedClaimWithLease,
  seedProject,
} from './support/fixtures';

function expectErrorCode(result: Result<unknown, ApplicationError>, code: ApplicationErrorCode): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

describe('audit support', () => {
  it('appends audit entries with generated ids and propagates failures', async () => {
    const ctx = createTestContext();
    const appended = await appendAudit(ctx, {
      actorId: DEVELOPER_ID,
      action: 'test.action',
      entityType: 'phase',
      entityId: PHASE_ID,
      occurredAt: NOW_ISO,
      metadata: { value: 1 },
    });
    expect(appended).toEqual({ ok: true, value: undefined });
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      id: ctx.ids.generated[0],
      action: 'test.action',
      entityId: PHASE_ID,
    });
    ctx.audit.failNext('append', internalError('audit down'));
    const failed = await appendAudit(ctx, {
      actorId: null,
      action: 'test.action',
      entityType: 'phase',
      entityId: PHASE_ID,
      occurredAt: NOW_ISO,
      metadata: {},
    });
    expect(failed).toEqual({ ok: false, error: internalError('audit down') });
  });
});

describe('dependency support', () => {
  it('returns unresolved dependencies from the project graph', async () => {
    const ctx = createTestContext();
    const dependency = makePhase({ id: PHASE_ID_2, dependsOn: [], status: 'published' });
    const phase = makePhase({
      id: PHASE_ID,
      dependsOn: [PHASE_ID_2],
      order: 1,
    });
    const unrelated = makePhase({
      id: PHASE_ID_3,
      dependsOn: [PHASE_ID_2],
      order: 2,
    });
    ctx.phases.seed(dependency, phase, unrelated);

    const unresolved = await loadUnresolvedDependencies(ctx.phases, phase);
    expect(unresolved).toEqual({ ok: true, value: [PHASE_ID_2] });

    ctx.phases.seed({ ...dependency, status: 'done' });
    const resolved = await loadUnresolvedDependencies(ctx.phases, phase);
    expect(resolved).toEqual({ ok: true, value: [] });
  });

  it('propagates repository and graph validation errors', async () => {
    const ctx = createTestContext();
    const phase = makePhase({ dependsOn: [PHASE_ID_2] });
    ctx.phases.seed(phase);
    const graphError = await loadUnresolvedDependencies(ctx.phases, phase);
    expect(graphError.ok).toBe(false);
    if (!graphError.ok) {
      expect(graphError.error.code).toBe('validation_failed');
      expect(graphError.error.message).toContain('unknown phase');
    }

    ctx.phases.failNext('listByProject', internalError('db down'));
    const listError = await loadUnresolvedDependencies(ctx.phases, phase);
    expect(listError).toEqual({ ok: false, error: internalError('db down') });
  });
});

describe('domain result support', () => {
  it('maps domain results into application results', () => {
    expect(fromDomain(ok(42))).toEqual({ ok: true, value: 42 });
    expect(
      fromDomain({
        ok: false,
        error: { code: 'validation_failed', field: 'title', message: 'Missing title' },
      }),
    ).toEqual({
      ok: false,
      error: { code: 'validation_failed', field: 'title', message: 'Missing title' },
    });
  });
});

describe('event metadata and execution support', () => {
  it('builds event metadata from id and timestamp ports', () => {
    const ctx = createTestContext();
    expect(eventMeta(ctx.ids, PHASE_ID, NOW_ISO)).toEqual({
      id: ctx.ids.generated[0],
      aggregateId: PHASE_ID,
      occurredAt: NOW_ISO,
    });
  });

  it('publishes events only after a successful unit of work', async () => {
    const ctx = createTestContext();
    const deps = { uow: ctx.uow, eventBus: ctx.events };
    const first = { type: 'phase.unlocked' } as unknown as DomainEvent;
    const second = { type: 'phase.locked' } as unknown as DomainEvent;

    const failed = await executeWithEvents(deps, () => Promise.resolve(err(claimConflict(PHASE_ID))));
    expect(failed.ok).toBe(false);
    expect(ctx.events.batches).toHaveLength(0);

    const empty = await executeWithEvents(deps, () => Promise.resolve(ok(1)));
    expect(empty).toEqual({ ok: true, value: 1 });
    expect(ctx.events.batches).toHaveLength(0);

    const success = await executeWithEvents(deps, (events) => {
      events.push(first, second);
      return Promise.resolve(ok('done'));
    });
    expect(success).toEqual({ ok: true, value: 'done' });
    expect(ctx.events.batches).toEqual([[first, second]]);

    ctx.events.failNext(internalError('broker down'));
    const publishFailed = await executeWithEvents(deps, (events) => {
      events.push(first);
      return Promise.resolve(ok('again'));
    });
    expect(publishFailed).toEqual({ ok: false, error: internalError('broker down') });

    ctx.uow.failNext(internalError('tx failed'));
    let ran = false;
    const uowFailed = await executeWithEvents(deps, () => {
      ran = true;
      return Promise.resolve(ok('never'));
    });
    expect(uowFailed).toEqual({ ok: false, error: internalError('tx failed') });
    expect(ran).toBe(false);
  });
});

describe('instant and role support', () => {
  it('reads an instant from the clock and rejects invalid dates', () => {
    const ctx = createTestContext();
    const valid = currentInstant(ctx.clock);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.iso).toBe(NOW_ISO);
      expect(valid.value.date.toISOString()).toBe(NOW_ISO);
    }
    ctx.clock.invalidate();
    const invalid = currentInstant(ctx.clock);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('internal_error');
  });

  it('enforces a required role', () => {
    expect(requireRole(MANAGER, 'manager', 'nope')).toEqual({ ok: true, value: undefined });
    expect(requireRole(DEVELOPER, 'manager', 'nope')).toEqual({
      ok: false,
      error: forbidden('nope'),
    });
  });
});

describe('lease duration support', () => {
  it('resolves default and custom lease durations', () => {
    expect(resolveLeaseDuration()).toEqual({ ok: true, value: DEFAULT_CLAIM_LEASE_MS });
    expect(resolveLeaseDuration(1000)).toEqual({ ok: true, value: 1000 });
    const invalid = resolveLeaseDuration(0);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe('validation_failed');
      expect(invalid.error).toMatchObject({ field: 'leaseDurationMs' });
    }
    expect(validateLeaseDuration(1.5).ok).toBe(false);
  });
});

describe('phase access support', () => {
  it('authorizes managers who own the phase project', async () => {
    const ctx = createTestContext();
    const phase = makePhase();
    expect(await requireManagerOwnsPhase(ctx.projects, DEVELOPER, phase)).toEqual({
      ok: false,
      error: forbidden('Only managers can manage projects'),
    });

    ctx.projects.failNext('findById', internalError('db'));
    expect(await requireManagerOwnsPhase(ctx.projects, MANAGER, phase)).toEqual({
      ok: false,
      error: internalError('db'),
    });

    expectErrorCode(await requireManagerOwnsPhase(ctx.projects, MANAGER, phase), 'not_found');

    seedProject(ctx);
    expect(await requireManagerOwnsPhase(ctx.projects, OTHER_MANAGER, phase)).toEqual({
      ok: false,
      error: forbidden('Only the project owner can manage this project'),
    });
    expect(await requireManagerOwnsPhase(ctx.projects, MANAGER, phase)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it('validates active claim ownership', async () => {
    const ctx = createTestContext();
    const phase = makePhase();
    ctx.phases.seed(phase);

    expectErrorCode(await requireClaimOwner(ctx.claims, phase.id, DEVELOPER_ID, NOW_ISO), 'lease_expired');

    ctx.claims.failNext('findActiveByPhaseId', internalError('db'));
    expect(await requireClaimOwner(ctx.claims, phase.id, DEVELOPER_ID, NOW_ISO)).toEqual({
      ok: false,
      error: internalError('db'),
    });

    const claim = seedClaimWithLease(ctx);
    expect(await requireClaimOwner(ctx.claims, phase.id, DEVELOPER_ID, NOW_ISO)).toEqual({
      ok: true,
      value: claim,
    });
    expectErrorCode(await requireClaimOwner(ctx.claims, phase.id, OTHER_DEVELOPER.id, NOW_ISO), 'forbidden');
    expectErrorCode(await requireClaimOwner(ctx.claims, phase.id, DEVELOPER_ID, LEASE_ISO), 'lease_expired');
  });

  it('authorizes manager owners or active claim owners', async () => {
    const ctx = createTestContext();
    const phase = seedBasics(ctx).phase;
    expect(await requireManagerOrClaimOwner(ctx, MANAGER, phase, NOW_ISO)).toEqual({
      ok: true,
      value: undefined,
    });
    expectErrorCode(await requireManagerOrClaimOwner(ctx, OTHER_MANAGER, phase, NOW_ISO), 'forbidden');
    expectErrorCode(await requireManagerOrClaimOwner(ctx, DEVELOPER, phase, NOW_ISO), 'lease_expired');
    seedClaimWithLease(ctx);
    expect(await requireManagerOrClaimOwner(ctx, DEVELOPER, phase, NOW_ISO)).toEqual({
      ok: true,
      value: undefined,
    });
  });
});

describe('validation support', () => {
  it('parses bounded text and http urls', () => {
    expect(parseTextField('  hello  ', 'summary', 1, 20)).toEqual({ ok: true, value: 'hello' });
    const empty = parseTextField('', 'summary', 1, 20);
    expectErrorCode(empty, 'validation_failed');
    if (!empty.ok) expect(empty.error).toEqual(validationFailed('Expected at least 1 characters', 'summary'));
    expect(parseTextField('too long', 'summary', 1, 3).ok).toBe(false);
    expect(parseWebUrl('https://example.com/pr/1', 'prUrl')).toEqual({
      ok: true,
      value: 'https://example.com/pr/1',
    });
    expect(parseWebUrl('http://example.com', 'prUrl')).toEqual({
      ok: true,
      value: 'http://example.com',
    });
    const badUrl = parseWebUrl('ftp://example.com', 'prUrl');
    expectErrorCode(badUrl, 'validation_failed');
    if (!badUrl.ok) expect(badUrl.error).toEqual(validationFailed('prUrl must be an http(s) URL', 'prUrl'));
    expect(parseWebUrl('', 'prUrl').ok).toBe(false);
    expect(parseWebUrl(`https://example.com/${'a'.repeat(30)}`, 'prUrl', 20).ok).toBe(false);
  });
});

describe('workflow support', () => {
  it('loads phases and projects with not_found semantics', async () => {
    const ctx = createTestContext();
    const { phase, project } = seedBasics(ctx);
    expect(await loadPhase(ctx.phases, phase.id)).toEqual({ ok: true, value: phase });
    expect(await loadProject(ctx.projects, project.id)).toEqual({ ok: true, value: project });
    expectErrorCode(await loadPhase(ctx.phases, PHASE_ID_2), 'not_found');
    expectErrorCode(await loadProject(ctx.projects, OTHER_PROJECT_ID), 'not_found');
    ctx.phases.failNext('findById', internalError('db'));
    expect(await loadPhase(ctx.phases, phase.id)).toEqual({
      ok: false,
      error: internalError('db'),
    });
    ctx.projects.failNext('findById', internalError('db'));
    expect(await loadProject(ctx.projects, project.id)).toEqual({
      ok: false,
      error: internalError('db'),
    });
  });

  it('checks project ownership and developer role', () => {
    const project = makeProject();
    expect(requireManagerOwnsProject(DEVELOPER, project)).toEqual({
      ok: false,
      error: forbidden('Only managers can manage projects'),
    });
    expect(requireManagerOwnsProject(OTHER_MANAGER, project)).toEqual({
      ok: false,
      error: forbidden('Only the project owner can manage this project'),
    });
    expect(requireManagerOwnsProject(MANAGER, project)).toEqual({ ok: true, value: undefined });
    expect(requireDeveloper(DEVELOPER, 'work')).toEqual({ ok: true, value: undefined });
    expect(requireDeveloper(MANAGER, 'work')).toEqual({
      ok: false,
      error: forbidden('Only developers can work'),
    });
  });

  it('loads active claims with lease_expired semantics', async () => {
    const ctx = createTestContext();
    seedBasics(ctx);
    expectErrorCode(await loadActiveClaim(ctx.claims, PHASE_ID), 'lease_expired');
    ctx.claims.failNext('findActiveByPhaseId', internalError('db'));
    expect(await loadActiveClaim(ctx.claims, PHASE_ID)).toEqual({
      ok: false,
      error: internalError('db'),
    });
    const claim = makeClaim();
    ctx.claims.seed(claim);
    expect(await loadActiveClaim(ctx.claims, PHASE_ID)).toEqual({ ok: true, value: claim });
  });

  it('transitions phases through the domain state machine', () => {
    const published = makePhase({ status: 'published' });
    const claimed = transitionPhase(published, 'Claim', NOW_ISO);
    expect(claimed.ok).toBe(true);
    if (claimed.ok) {
      expect(claimed.value.status).toBe('claimed');
      expect(claimed.value.version).toBe(published.version + 1);
    }
    const invalid = transitionPhase(makePhase({ status: 'draft' }), 'Submit', NOW_ISO);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('invalid_transition');
    const badNow = transitionPhase(published, 'Claim', 'not-a-date');
    expect(badNow.ok).toBe(false);
    if (!badNow.ok) expect(badNow.error.code).toBe('validation_failed');
  });
});
