import { describe, expect, it } from 'vitest';

import { ClaimSchema } from '../src/claim';
import { ApiErrorSchema, ERROR_CODES } from '../src/error';
import { GiftSchema } from '../src/gift';
import { SparkLedgerEntrySchema, XpLedgerEntrySchema } from '../src/ledger';
import { PageQuerySchema, PageSchema } from '../src/pagination';
import { PhaseSchema } from '../src/phase';
import { ProjectSchema } from '../src/project';
import { SubphaseSchema } from '../src/subphase';
import { UserSchema } from '../src/user';
import {
  expectParses,
  expectRejects,
  ids,
  validApiError,
  validClaim,
  validGift,
  validPhase,
  validProject,
  validSparkLedgerEntry,
  validSubphase,
  validUser,
  validXpLedgerEntry,
} from './fixtures';

describe('transport contracts', () => {
  it('parses valid fixtures for every entity schema', () => {
    expect(expectParses(UserSchema, validUser)).toEqual(validUser);
    expect(expectParses(ProjectSchema, validProject)).toEqual(validProject);
    expect(expectParses(PhaseSchema, validPhase)).toEqual(validPhase);
    expect(expectParses(SubphaseSchema, validSubphase)).toEqual(validSubphase);
    expect(expectParses(ClaimSchema, validClaim)).toEqual(validClaim);
    expect(expectParses(GiftSchema, validGift)).toEqual(validGift);
    expect(expectParses(XpLedgerEntrySchema, validXpLedgerEntry)).toEqual(validXpLedgerEntry);
    expect(expectParses(SparkLedgerEntrySchema, validSparkLedgerEntry)).toEqual(validSparkLedgerEntry);
  });

  it('rejects unknown keys on strict objects', () => {
    expectRejects(UserSchema, { ...validUser, isAdmin: true });
    expectRejects(ProjectSchema, { ...validProject, extra: 'nope' });
    expectRejects(PhaseSchema, { ...validPhase, extra: 1 });
    expectRejects(SubphaseSchema, { ...validSubphase, extra: true });
    expectRejects(ClaimSchema, { ...validClaim, extra: 'x' });
    expectRejects(GiftSchema, { ...validGift, extra: 'x' });
    expectRejects(XpLedgerEntrySchema, { ...validXpLedgerEntry, extra: 'x' });
    expectRejects(SparkLedgerEntrySchema, { ...validSparkLedgerEntry, extra: 'x' });
    expectRejects(ApiErrorSchema, { ...validApiError, extra: true });
    expectRejects(ApiErrorSchema, { error: { ...validApiError.error, extra: true } });
  });

  it('validates enum values and reports nested paths', () => {
    expectRejects(UserSchema, { ...validUser, role: 'admin' }, ['role']);
    expectRejects(ProjectSchema, { ...validProject, visibility: 'secret' }, ['visibility']);
    expectRejects(PhaseSchema, { ...validPhase, status: 'shipped' }, ['status']);
    expectRejects(ClaimSchema, { ...validClaim, status: 'paused' }, ['status']);
    expectRejects(GiftSchema, { ...validGift, kind: 'unknown' }, ['kind']);
    expectRejects(PageQuerySchema, { limit: 10, extra: true });
  });

  it('rejects invalid field bounds', () => {
    expectRejects(UserSchema, { ...validUser, email: 'not-an-email' }, ['email']);
    expectRejects(UserSchema, { ...validUser, displayName: '' }, ['displayName']);
    expectRejects(UserSchema, { ...validUser, version: 0 }, ['version']);
    expectRejects(ProjectSchema, { ...validProject, title: 'x'.repeat(121) }, ['title']);
    expectRejects(ProjectSchema, { ...validProject, brief: '' }, ['brief']);
    expectRejects(ProjectSchema, { ...validProject, sparksBudget: -1 }, ['sparksBudget']);
    expectRejects(PhaseSchema, { ...validPhase, slug: 'Bad Slug' }, ['slug']);
    expectRejects(PhaseSchema, { ...validPhase, order: -1 }, ['order']);
    expectRejects(PhaseSchema, { ...validPhase, dependsOn: [ids.phase, ids.phase] }, ['dependsOn']);
    expectRejects(
      PhaseSchema,
      {
        ...validPhase,
        acceptanceCriteria: new Array<string>(51).fill('criterion'),
      },
      ['acceptanceCriteria'],
    );
    expectRejects(SubphaseSchema, { ...validSubphase, title: '' }, ['title']);
    expectRejects(GiftSchema, { ...validGift, message: 'x'.repeat(281) }, ['message']);
    expectRejects(GiftSchema, { ...validGift, sparkCost: 0 }, ['sparkCost']);
    expectRejects(XpLedgerEntrySchema, { ...validXpLedgerEntry, balanceAfter: -1 }, ['balanceAfter']);
    expectRejects(
      SparkLedgerEntrySchema,
      {
        ...validSparkLedgerEntry,
        deltaSparks: Number.MAX_SAFE_INTEGER + 1,
      },
      ['deltaSparks'],
    );
  });

  it('enforces domain invariants in transport schemas', () => {
    expectRejects(ClaimSchema, { ...validClaim, leaseExpiresAt: validClaim.claimedAt }, ['leaseExpiresAt']);
    expectRejects(GiftSchema, { ...validGift, recipientId: validGift.senderId }, ['recipientId']);
  });

  it('validates API error envelope and code list', () => {
    expect(expectParses(ApiErrorSchema, validApiError)).toEqual(validApiError);
    expectRejects(ApiErrorSchema, { error: { ...validApiError.error, code: 'teapot' } }, ['error', 'code']);
    expectRejects(ApiErrorSchema, { error: { ...validApiError.error, message: '' } }, ['error', 'message']);
    expect(ERROR_CODES).toEqual([
      'validation_failed',
      'unauthenticated',
      'forbidden',
      'not_found',
      'conflict',
      'claim_conflict',
      'lease_expired',
      'invalid_transition',
      'dependency_not_ready',
      'rate_limited',
      'quota_exhausted',
      'provider_unavailable',
      'internal_error',
    ]);
  });

  it('applies pagination defaults and validates page payloads', () => {
    expect(expectParses(PageQuerySchema, {})).toEqual({ limit: 20, offset: 0 });
    expect(expectParses(PageQuerySchema, { limit: 100, offset: 5 })).toEqual({ limit: 100, offset: 5 });
    expectRejects(PageQuerySchema, { limit: 0 });
    expectRejects(PageQuerySchema, { limit: 101 });
    expectRejects(PageQuerySchema, { offset: -1 });

    const UserPageSchema = PageSchema(UserSchema);
    const page = { items: [validUser], total: 1, limit: 20, offset: 0 };
    expect(expectParses(UserPageSchema, page)).toEqual(page);
    expectRejects(UserPageSchema, { ...page, extra: true });
    expectRejects(UserPageSchema, { ...page, items: [{ ...validUser, role: 'admin' }] }, [
      'items',
      0,
      'role',
    ]);
    expectRejects(UserPageSchema, { ...page, total: -1 }, ['total']);
  });
});
