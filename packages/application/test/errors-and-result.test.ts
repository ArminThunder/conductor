import { cycleError, type DomainError } from '@conductor/domain';
import { describe, expect, it } from 'vitest';

import {
  APPLICATION_ERROR_CODES,
  claimConflict,
  conflict,
  dependencyNotReady,
  err,
  flatMap,
  forbidden,
  internalError,
  invalidTransition,
  isApplicationErrorCode,
  isErr,
  isOk,
  leaseExpired,
  map,
  notFound,
  ok,
  providerUnavailable,
  quotaExhausted,
  rateLimited,
  toApplicationError,
  unauthenticated,
  validationFailed,
  type ApplicationError,
} from '../src/index';

describe('application error factories', () => {
  it('constructs validation, auth, forbidden and not_found errors', () => {
    expect(validationFailed('bad input')).toEqual({
      code: 'validation_failed',
      message: 'bad input',
    });
    expect(validationFailed('bad field', 'title')).toEqual({
      code: 'validation_failed',
      message: 'bad field',
      field: 'title',
    });
    expect(unauthenticated()).toEqual({
      code: 'unauthenticated',
      message: 'Authentication required',
    });
    expect(unauthenticated('Sign in first')).toEqual({
      code: 'unauthenticated',
      message: 'Sign in first',
    });
    expect(forbidden()).toEqual({
      code: 'forbidden',
      message: 'You do not have permission to perform this action',
    });
    expect(forbidden('Nope')).toEqual({ code: 'forbidden', message: 'Nope' });
    expect(notFound('Project')).toEqual({
      code: 'not_found',
      message: 'Project not found',
      resource: 'Project',
    });
    expect(notFound('Project', 'p-1')).toEqual({
      code: 'not_found',
      message: 'Project p-1 not found',
      resource: 'Project',
    });
    expect(conflict('Already exists')).toEqual({
      code: 'conflict',
      message: 'Already exists',
    });
  });

  it('constructs claim, lease and transition errors with optional fields', () => {
    expect(claimConflict()).toEqual({
      code: 'claim_conflict',
      message: 'Phase already has an active claim',
    });
    expect(claimConflict('p-1')).toEqual({
      code: 'claim_conflict',
      message: 'Phase already has an active claim',
      phaseId: 'p-1',
    });
    expect(claimConflict(undefined, 'custom')).toEqual({
      code: 'claim_conflict',
      message: 'custom',
    });
    expect(leaseExpired()).toEqual({
      code: 'lease_expired',
      message: 'Claim lease is missing or expired',
    });
    expect(leaseExpired('2026-12-19T10:15:00.000Z')).toEqual({
      code: 'lease_expired',
      message: 'Claim lease is missing or expired',
      leaseExpiresAt: '2026-12-19T10:15:00.000Z',
    });
    expect(leaseExpired(undefined, 'custom lease')).toEqual({
      code: 'lease_expired',
      message: 'custom lease',
    });
    expect(invalidTransition('Cannot do that')).toEqual({
      code: 'invalid_transition',
      message: 'Cannot do that',
    });
    expect(invalidTransition('Cannot do that', 'draft')).toEqual({
      code: 'invalid_transition',
      message: 'Cannot do that',
      from: 'draft',
    });
    expect(invalidTransition('Cannot do that', undefined, 'Submit')).toEqual({
      code: 'invalid_transition',
      message: 'Cannot do that',
      command: 'Submit',
    });
    expect(invalidTransition('Cannot do that', 'draft', 'Submit')).toEqual({
      code: 'invalid_transition',
      message: 'Cannot do that',
      from: 'draft',
      command: 'Submit',
    });
  });

  it('constructs dependency, rate limit and upstream errors', () => {
    expect(dependencyNotReady('p-1', ['p-2', 'p-3'])).toEqual({
      code: 'dependency_not_ready',
      message: 'Phase p-1 has unmet dependencies: p-2, p-3',
      phaseId: 'p-1',
      unresolved: ['p-2', 'p-3'],
    });
    expect(rateLimited()).toEqual({
      code: 'rate_limited',
      message: 'Too many requests',
    });
    expect(rateLimited('Slow down')).toEqual({
      code: 'rate_limited',
      message: 'Slow down',
    });
    expect(rateLimited('Slow down', 30)).toEqual({
      code: 'rate_limited',
      message: 'Slow down',
      retryAfterSeconds: 30,
    });
    expect(quotaExhausted()).toEqual({
      code: 'quota_exhausted',
      message: 'No usable AI quota remains',
    });
    expect(quotaExhausted('Quota gone')).toEqual({
      code: 'quota_exhausted',
      message: 'Quota gone',
    });
    expect(providerUnavailable()).toEqual({
      code: 'provider_unavailable',
      message: 'Upstream provider is unavailable',
    });
    expect(providerUnavailable('Gemini down')).toEqual({
      code: 'provider_unavailable',
      message: 'Gemini down',
    });
    expect(internalError()).toEqual({
      code: 'internal_error',
      message: 'Unexpected internal error',
    });
    expect(internalError('Boom')).toEqual({
      code: 'internal_error',
      message: 'Boom',
    });
  });

  it('maps every domain error into a safe application error', () => {
    expect(toApplicationError({ code: 'validation_failed', message: 'bad', field: 'goal' })).toEqual({
      code: 'validation_failed',
      message: 'bad',
      field: 'goal',
    });
    expect(
      toApplicationError({
        code: 'invalid_transition',
        message: 'Cannot Submit a phase in published state',
        from: 'published',
        command: 'Submit',
      }),
    ).toEqual({
      code: 'invalid_transition',
      message: 'Cannot Submit a phase in published state',
      from: 'published',
      command: 'Submit',
    });
    const cycle = toApplicationError({
      code: 'dependency_cycle',
      message: 'Dependency cycle detected: a -> b -> a',
      cycle: ['a', 'b', 'a'],
    });
    expect(cycle).toEqual({
      code: 'validation_failed',
      message: 'Dependency cycle detected: a -> b -> a',
      field: 'dependsOn',
      details: [{ path: 'dependsOn', message: 'Dependency cycle detected: a -> b -> a' }],
    });
    expect(
      toApplicationError({
        code: 'dependency_not_ready',
        message: 'unmet',
        phaseId: 'p-1',
        unresolved: ['p-2'],
      }),
    ).toEqual({
      code: 'dependency_not_ready',
      message: 'Phase p-1 has unmet dependencies: p-2',
      phaseId: 'p-1',
      unresolved: ['p-2'],
    });
    expect(
      toApplicationError({ code: 'claim_conflict', message: 'already claimed', phaseId: 'p-1' }),
    ).toEqual({ code: 'claim_conflict', message: 'already claimed', phaseId: 'p-1' });
    expect(
      toApplicationError({
        code: 'lease_expired',
        message: 'expired',
        leaseExpiresAt: '2026-12-19T10:15:00.000Z',
      }),
    ).toEqual({
      code: 'lease_expired',
      message: 'expired',
      leaseExpiresAt: '2026-12-19T10:15:00.000Z',
    });
    expect(toApplicationError({ code: 'forbidden', message: 'Nope' })).toEqual({
      code: 'forbidden',
      message: 'Nope',
    });
    const sanity: DomainError = { code: 'forbidden', message: 'sanity' };
    expect(sanity.code).toBe('forbidden');
  });

  it('maps domain errors from helper constructors', () => {
    expect(toApplicationError(cycleError(['a', 'a']))).toEqual({
      code: 'validation_failed',
      message: 'Dependency cycle detected: a -> a',
      field: 'dependsOn',
      details: [{ path: 'dependsOn', message: 'Dependency cycle detected: a -> a' }],
    });
  });

  it('exposes error codes and code guard', () => {
    expect(APPLICATION_ERROR_CODES).toContain('validation_failed');
    expect(APPLICATION_ERROR_CODES).toContain('internal_error');
    const error: ApplicationError = validationFailed('bad');
    expect(isApplicationErrorCode(error, 'validation_failed')).toBe(true);
    expect(isApplicationErrorCode(error, 'forbidden')).toBe(false);
  });
});

describe('result helpers', () => {
  it('supports ok/err guards, map and flatMap', () => {
    const success = ok(2);
    const failure = err('nope');
    expect(isOk(success)).toBe(true);
    expect(isOk(failure)).toBe(false);
    expect(isErr(failure)).toBe(true);
    expect(isErr(success)).toBe(false);
    expect(map(success, (value) => value * 2)).toEqual({ ok: true, value: 4 });
    expect(map(failure, (value: string) => value.length)).toEqual({ ok: false, error: 'nope' });
    expect(flatMap(success, (value) => ok(String(value)))).toEqual({ ok: true, value: '2' });
    expect(flatMap(success, () => err('mapped'))).toEqual({ ok: false, error: 'mapped' });
    expect(flatMap(failure, (value: string) => ok(value))).toEqual({ ok: false, error: 'nope' });
  });
});
