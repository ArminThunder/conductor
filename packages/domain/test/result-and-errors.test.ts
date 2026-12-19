import { describe, expect, it } from 'vitest';

import {
  claimConflictError,
  cycleError,
  dependencyNotReadyError,
  err,
  flatMap,
  forbiddenError,
  invalidTransitionError,
  isErr,
  isPhaseCode,
  isOk,
  leaseExpiredError,
  map,
  ok,
  validationError,
} from '../src/index';

describe('Result helpers', () => {
  it('creates Ok and Err values', () => {
    const success = ok(42);
    const failure = err('boom');
    expect(success).toEqual({ ok: true, value: 42 });
    expect(failure).toEqual({ ok: false, error: 'boom' });
  });

  it('narrows with isOk and isErr', () => {
    const success = ok(1);
    const failure = err('nope');
    expect(isOk(success)).toBe(true);
    expect(isOk(failure)).toBe(false);
    expect(isErr(failure)).toBe(true);
    expect(isErr(success)).toBe(false);
  });

  it('maps Ok values and passes Err through', () => {
    expect(map(ok(2), (value) => value * 3)).toEqual(ok(6));
    expect(map(err('bad'), () => 3)).toEqual(err('bad'));
  });

  it('flat-maps Ok values and passes Err through', () => {
    expect(flatMap(ok(2), (value) => ok(value + 1))).toEqual(ok(3));
    expect(flatMap(ok(2), () => err('inner'))).toEqual(err('inner'));
    expect(flatMap(err('outer'), () => ok(1))).toEqual(err('outer'));
  });
});

describe('domain error factories', () => {
  it('creates validation errors', () => {
    expect(validationError('title', 'Required')).toEqual({
      code: 'validation_failed',
      field: 'title',
      message: 'Required',
    });
  });

  it('creates invalid transition errors', () => {
    expect(invalidTransitionError('draft', 'Claim')).toEqual({
      code: 'invalid_transition',
      message: 'Cannot Claim a phase in draft state',
      from: 'draft',
      command: 'Claim',
    });
  });

  it('creates dependency cycle errors', () => {
    expect(cycleError(['P1', 'P2', 'P1'])).toEqual({
      code: 'dependency_cycle',
      message: 'Dependency cycle detected: P1 -> P2 -> P1',
      cycle: ['P1', 'P2', 'P1'],
    });
  });

  it('creates dependency not ready errors', () => {
    expect(dependencyNotReadyError('phase-1', ['P1', 'P2'])).toEqual({
      code: 'dependency_not_ready',
      message: 'Phase phase-1 has unmet dependencies: P1, P2',
      phaseId: 'phase-1',
      unresolved: ['P1', 'P2'],
    });
  });

  it('creates claim conflict errors', () => {
    expect(claimConflictError('phase-1')).toEqual({
      code: 'claim_conflict',
      message: 'Phase phase-1 already has an active claim',
      phaseId: 'phase-1',
    });
  });

  it('creates lease expired errors', () => {
    expect(leaseExpiredError('2026-01-01T00:00:00.000Z')).toEqual({
      code: 'lease_expired',
      message: 'Claim lease expired at 2026-01-01T00:00:00.000Z',
      leaseExpiresAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('creates forbidden errors', () => {
    expect(forbiddenError('Nope')).toEqual({ code: 'forbidden', message: 'Nope' });
  });
});

describe('phase code guards', () => {
  it('recognizes phase codes and rejects others', () => {
    expect(isPhaseCode('P0')).toBe(true);
    expect(isPhaseCode('P9')).toBe(true);
    expect(isPhaseCode('P10')).toBe(false);
    expect(isPhaseCode('p1')).toBe(false);
  });
});
