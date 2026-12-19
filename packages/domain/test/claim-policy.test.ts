import { describe, expect, it } from 'vitest';

import {
  createClaim,
  createPhase,
  MAX_SAFE_INTEGER,
  validateClaim,
  validateClaimOwnership,
  type Claim,
  type ClaimContext,
  type Phase,
  type PhaseId,
  type UserId,
} from '../src/index';

const NOW = '2026-12-19T10:00:00.000Z';
const LEASE = '2026-12-19T10:30:00.000Z';
const LATER = '2026-12-19T11:00:00.000Z';

const DEVELOPER = '00000000-0000-4000-8000-000000000001' as UserId;
const MANAGER = '00000000-0000-4000-8000-000000000002' as UserId;
const PROJECT_ID = '00000000-0000-4000-8000-000000000003';
const PHASE_ID = '00000000-0000-4000-8000-000000000004';
const PHASE_ID_2 = '00000000-0000-4000-8000-000000000005' as PhaseId;
const CLAIM_ID = '00000000-0000-4000-8000-000000000006';

function makePhase(status = 'published'): Phase {
  const result = createPhase({
    id: PHASE_ID,
    projectId: PROJECT_ID,
    title: 'Phase',
    goal: 'Goal',
    slug: 'phase',
    status,
    now: NOW,
  });
  if (!result.ok) throw new Error('invalid phase fixture');
  return result.value;
}

function makeClaim(status = 'active'): Claim {
  const result = createClaim({
    id: CLAIM_ID,
    phaseId: PHASE_ID,
    developerId: DEVELOPER,
    claimedAt: NOW,
    leaseExpiresAt: LEASE,
  });
  if (!result.ok) throw new Error('invalid claim fixture');
  if (status === 'active') return result.value;
  return { ...result.value, status: status as Claim['status'] };
}

function context(overrides: Partial<ClaimContext> = {}): ClaimContext {
  return {
    actorId: DEVELOPER,
    actorRole: 'developer',
    unresolvedDependencies: [],
    ...overrides,
  };
}

describe('validateClaim', () => {
  it('authorizes a developer when the phase is claimable and dependencies are done', () => {
    const result = validateClaim(makePhase(), context(), NOW, 30 * 60 * 1000);
    expect(result).toEqual({ ok: true, value: { leaseExpiresAt: LEASE } });
    if (result.ok) expect(Object.isFrozen(result.value)).toBe(true);
  });

  it('allows reclaiming abandoned phases', () => {
    expect(validateClaim(makePhase('abandoned'), context(), NOW, 30 * 60 * 1000)).toEqual({
      ok: true,
      value: { leaseExpiresAt: LEASE },
    });
  });

  it('rejects managers', () => {
    const result = validateClaim(makePhase(), context({ actorRole: 'manager' }), NOW, 1000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('forbidden');
  });

  it('rejects malformed current time', () => {
    const result = validateClaim(makePhase(), context(), 'bad', 1000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('validation_failed');
  });

  it('reports active and expired claims', () => {
    const active = validateClaim(
      makePhase('claimed'),
      context({ activeClaim: makeClaim() }),
      '2026-12-19T10:15:00.000Z',
      1000,
    );
    expect(active.ok).toBe(false);
    if (!active.ok) {
      expect(active.error.code).toBe('claim_conflict');
      if (active.error.code === 'claim_conflict') expect(active.error.phaseId).toBe(PHASE_ID);
    }
    const expired = validateClaim(makePhase('published'), context({ activeClaim: makeClaim() }), LEASE, 1000);
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error.code).toBe('lease_expired');
    const released = validateClaim(
      makePhase('published'),
      context({ activeClaim: makeClaim('released') }),
      NOW,
      1000,
    );
    expect(released.ok).toBe(true);
  });

  it('rejects phases that are not published or abandoned', () => {
    for (const status of ['draft', 'claimed', 'in_progress', 'in_review', 'done', 'blocked']) {
      const result = validateClaim(makePhase(status), context(), NOW, 1000);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_transition');
        if (result.error.code === 'invalid_transition') expect(result.error.from).toBe(status);
      }
    }
  });

  it('rejects phases with unresolved dependencies', () => {
    const unresolved = [PHASE_ID_2];
    const result = validateClaim(makePhase(), context({ unresolvedDependencies: unresolved }), NOW, 1000);
    expect(result.ok).toBe(false);
    if (!result.ok && result.error.code === 'dependency_not_ready') {
      expect(result.error.unresolved).toEqual(unresolved);
    }
  });

  it('validates lease durations and arithmetic overflow', () => {
    const zero = validateClaim(makePhase(), context(), NOW, 0);
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.error.code).toBe('validation_failed');
    const overflow = validateClaim(makePhase(), context(), NOW, MAX_SAFE_INTEGER);
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) expect(overflow.error.code).toBe('validation_failed');
  });
});

describe('validateClaimOwnership', () => {
  it('accepts the owner of an active unexpired claim', () => {
    const claim = makeClaim();
    const result = validateClaimOwnership(claim, DEVELOPER, '2026-12-19T10:15:00.000Z');
    expect(result).toEqual({ ok: true, value: claim });
  });

  it('rejects a malformed timestamp', () => {
    const result = validateClaimOwnership(makeClaim(), DEVELOPER, 'bad');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('validation_failed');
  });

  it('rejects non-owners', () => {
    const result = validateClaimOwnership(makeClaim(), MANAGER, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('forbidden');
  });

  it('rejects claims that are no longer active', () => {
    const result = validateClaimOwnership(makeClaim('released'), DEVELOPER, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid_transition');
  });

  it('rejects expired leases at and after the deadline', () => {
    const atDeadline = validateClaimOwnership(makeClaim(), DEVELOPER, LEASE);
    const after = validateClaimOwnership(makeClaim(), DEVELOPER, LATER);
    expect(atDeadline.ok).toBe(false);
    expect(after.ok).toBe(false);
    if (!atDeadline.ok) expect(atDeadline.error.code).toBe('lease_expired');
    if (!after.ok) expect(after.error.code).toBe('lease_expired');
  });
});
