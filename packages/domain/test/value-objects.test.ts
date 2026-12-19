import { describe, expect, it } from 'vitest';

import {
  addMilliseconds,
  addSparks,
  addXp,
  isUtcTimestamp,
  isValidEntityId,
  MAX_SAFE_INTEGER,
  parseBranchName,
  parseClaimId,
  parseEmail,
  parseGiftId,
  parseLedgerEntryId,
  parseNonNegativeSafeInt,
  parsePhaseId,
  parsePhaseStatus,
  parsePositiveSafeInt,
  parseProjectId,
  parseProjectVisibility,
  parseRole,
  parseSafeInteger,
  parseSignedSafeInt,
  parseSlug,
  parseSparkAmount,
  parseSubphaseId,
  parseTimestamp,
  parseUserId,
  parseXpAmount,
  parseBoundedText,
  ROLES,
  PHASE_STATUSES,
  PROJECT_VISIBILITIES,
  subtractSparks,
  subtractXp,
} from '../src/index';

const NOW = '2026-12-19T10:00:00.000Z';
const UUID_1 = '00000000-0000-4000-8000-000000000001';
const UUID_2 = '00000000-0000-4000-8000-000000000002';
const ULID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';

describe('numbers', () => {
  it('validates safe integers', () => {
    expect(parseSafeInteger(0, 'x')).toEqual({ ok: true, value: 0 });
    expect(parseSafeInteger(-5, 'x')).toEqual({ ok: true, value: -5 });
    expect(parseSafeInteger(1.5, 'x').ok).toBe(false);
    expect(parseSafeInteger(Number.NaN, 'x').ok).toBe(false);
    expect(parseSafeInteger(MAX_SAFE_INTEGER + 1, 'x').ok).toBe(false);
  });

  it('validates non-negative safe integers', () => {
    expect(parseNonNegativeSafeInt(0, 'x')).toEqual({ ok: true, value: 0 });
    expect(parseNonNegativeSafeInt(7, 'x')).toEqual({ ok: true, value: 7 });
    expect(parseNonNegativeSafeInt(-1, 'x').ok).toBe(false);
    expect(parseNonNegativeSafeInt(0.5, 'x').ok).toBe(false);
  });

  it('validates positive safe integers', () => {
    expect(parsePositiveSafeInt(1, 'x')).toEqual({ ok: true, value: 1 });
    expect(parsePositiveSafeInt(0, 'x').ok).toBe(false);
    expect(parsePositiveSafeInt(-2, 'x').ok).toBe(false);
    expect(parsePositiveSafeInt(Number.POSITIVE_INFINITY, 'x').ok).toBe(false);
  });

  it('validates signed safe integers', () => {
    expect(parseSignedSafeInt(-3, 'x')).toEqual({ ok: true, value: -3 });
    expect(parseSignedSafeInt(3, 'x')).toEqual({ ok: true, value: 3 });
    expect(parseSignedSafeInt(1.25, 'x').ok).toBe(false);
    expect(parseSignedSafeInt(MAX_SAFE_INTEGER + 1, 'x').ok).toBe(false);
  });
});

describe('timestamps', () => {
  it('accepts valid UTC timestamps with optional milliseconds', () => {
    expect(isUtcTimestamp(NOW)).toBe(true);
    expect(isUtcTimestamp('2026-12-19T10:00:00Z')).toBe(true);
    expect(isUtcTimestamp('2024-02-29T23:59:59.999Z')).toBe(true);
    expect(isUtcTimestamp('0099-01-01T00:00:00.000Z')).toBe(true);
  });

  it('rejects malformed, non-UTC or impossible timestamps', () => {
    expect(isUtcTimestamp('2026-12-19 10:00:00Z')).toBe(false);
    expect(isUtcTimestamp('2026-12-19T10:00:00+02:00')).toBe(false);
    expect(isUtcTimestamp('2026-13-01T00:00:00.000Z')).toBe(false);
    expect(isUtcTimestamp('2026-02-30T00:00:00.000Z')).toBe(false);
    expect(isUtcTimestamp('2026-01-01T24:00:00.000Z')).toBe(false);
    expect(isUtcTimestamp('2026-01-01T00:00:00.1234Z')).toBe(false);
    expect(isUtcTimestamp('')).toBe(false);
  });

  it('parses timestamps with default and explicit field names', () => {
    expect(parseTimestamp(NOW)).toEqual({ ok: true, value: NOW });
    expect(parseTimestamp(NOW, 'createdAt')).toEqual({ ok: true, value: NOW });
    const invalid = parseTimestamp('not-a-date', 'createdAt');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.field).toBe('createdAt');
  });

  it('adds milliseconds within the supported range', () => {
    expect(addMilliseconds(NOW, 60_000)).toEqual({ ok: true, value: '2026-12-19T10:01:00.000Z' });
    expect(addMilliseconds(NOW, -1000, 'start')).toEqual({
      ok: true,
      value: '2026-12-19T09:59:59.000Z',
    });
  });

  it('rejects invalid arithmetic inputs and overflow', () => {
    expect(addMilliseconds('bad', 1).ok).toBe(false);
    expect(addMilliseconds(NOW, 1.5).ok).toBe(false);
    expect(addMilliseconds('9999-12-31T23:59:59.999Z', 1).ok).toBe(false);
    expect(addMilliseconds('0000-01-01T00:00:00.000Z', -1).ok).toBe(false);
    expect(addMilliseconds('0000-01-01T00:00:00.000Z', 1).ok).toBe(true);
  });
});

describe('identifiers', () => {
  it('accepts UUID and ULID identifiers', () => {
    expect(isValidEntityId(UUID_1)).toBe(true);
    expect(isValidEntityId(ULID)).toBe(true);
    expect(isValidEntityId('not-an-id')).toBe(false);
    expect(isValidEntityId('')).toBe(false);
  });

  it('parses every branded identifier type', () => {
    const parsers = [
      [parseUserId, 'userId'],
      [parseProjectId, 'projectId'],
      [parsePhaseId, 'phaseId'],
      [parseSubphaseId, 'subphaseId'],
      [parseClaimId, 'claimId'],
      [parseGiftId, 'giftId'],
      [parseLedgerEntryId, 'ledgerEntryId'],
    ] as const;
    for (const [parse, field] of parsers) {
      expect(parse(UUID_1)).toEqual({ ok: true, value: UUID_1 });
      const failure = parse('bad');
      expect(failure.ok).toBe(false);
      if (!failure.ok) expect(failure.error.field).toBe(field);
    }
  });
});

describe('email, role and status value objects', () => {
  it('normalizes valid emails and rejects invalid ones', () => {
    expect(parseEmail('  Dev@Example.COM ')).toEqual({ ok: true, value: 'dev@example.com' });
    expect(parseEmail('').ok).toBe(false);
    expect(parseEmail('   ').ok).toBe(false);
    expect(parseEmail('missing-at.example.com').ok).toBe(false);
    expect(parseEmail('a@b.c').ok).toBe(true);
    expect(parseEmail(`${'a'.repeat(250)}@b.co`).ok).toBe(false);
  });

  it('parses roles', () => {
    expect(ROLES).toEqual(['manager', 'developer']);
    expect(parseRole('manager')).toEqual({ ok: true, value: 'manager' });
    expect(parseRole('developer')).toEqual({ ok: true, value: 'developer' });
    expect(parseRole('admin').ok).toBe(false);
  });

  it('parses phase statuses', () => {
    expect(parsePhaseStatus('draft')).toEqual({ ok: true, value: 'draft' });
    expect(parsePhaseStatus('abandoned')).toEqual({ ok: true, value: 'abandoned' });
    for (const status of PHASE_STATUSES) {
      expect(parsePhaseStatus(status).ok).toBe(true);
    }
    expect(parsePhaseStatus('unknown').ok).toBe(false);
  });

  it('parses project visibilities', () => {
    expect(PROJECT_VISIBILITIES).toEqual(['public', 'invite_only', 'private']);
    for (const visibility of PROJECT_VISIBILITIES) {
      expect(parseProjectVisibility(visibility).ok).toBe(true);
    }
    expect(parseProjectVisibility('secret').ok).toBe(false);
  });
});

describe('bounded text and slugs', () => {
  it('trims bounded text and enforces bounds', () => {
    expect(parseBoundedText('  hello  ', 'title', 1, 10)).toEqual({ ok: true, value: 'hello' });
    expect(parseBoundedText('   ', 'title', 1, 10).ok).toBe(false);
    expect(parseBoundedText('too long', 'title', 1, 3).ok).toBe(false);
  });

  it('parses slugs with default and explicit fields', () => {
    expect(parseSlug('phase-one')).toEqual({ ok: true, value: 'phase-one' });
    expect(parseSlug('phase-2', 'phaseSlug')).toEqual({ ok: true, value: 'phase-2' });
    expect(parseSlug('').ok).toBe(false);
    expect(parseSlug('a'.repeat(81)).ok).toBe(false);
    expect(parseSlug('Phase_One').ok).toBe(false);
  });

  it('parses branch names', () => {
    expect(parseBranchName('phase/P1-domain-core')).toEqual({
      ok: true,
      value: 'phase/P1-domain-core',
    });
    expect(parseBranchName('phase/P0-bootstrap').ok).toBe(true);
    expect(parseBranchName('').ok).toBe(false);
    expect(parseBranchName(`phase/P1-${'a'.repeat(120)}`).ok).toBe(false);
    expect(parseBranchName('feature/foo').ok).toBe(false);
    expect(parseBranchName('phase/P1-').ok).toBe(false);
  });
});

describe('XP and Spark arithmetic', () => {
  it('parses non-negative amounts', () => {
    expect(parseXpAmount(0)).toEqual({ ok: true, value: 0 });
    expect(parseXpAmount(10, 'award')).toEqual({ ok: true, value: 10 });
    expect(parseXpAmount(-1).ok).toBe(false);
    expect(parseSparkAmount(0)).toEqual({ ok: true, value: 0 });
    expect(parseSparkAmount(5, 'cost')).toEqual({ ok: true, value: 5 });
    expect(parseSparkAmount(-1).ok).toBe(false);
  });

  it('adds and subtracts XP without going negative', () => {
    const ten = parseXpAmount(10);
    const three = parseXpAmount(3);
    const max = parseXpAmount(MAX_SAFE_INTEGER);
    if (!ten.ok || !three.ok || !max.ok) throw new Error('fixture');
    expect(addXp(ten.value, three.value)).toEqual({ ok: true, value: 13 });
    expect(subtractXp(ten.value, three.value)).toEqual({ ok: true, value: 7 });
    expect(subtractXp(three.value, three.value)).toEqual({ ok: true, value: 0 });
    expect(subtractXp(three.value, ten.value).ok).toBe(false);
    expect(addXp(max.value, three.value).ok).toBe(false);
  });

  it('adds and subtracts Sparks without going negative', () => {
    const ten = parseSparkAmount(10);
    const three = parseSparkAmount(3);
    const max = parseSparkAmount(MAX_SAFE_INTEGER);
    if (!ten.ok || !three.ok || !max.ok) throw new Error('fixture');
    expect(addSparks(ten.value, three.value)).toEqual({ ok: true, value: 13 });
    expect(subtractSparks(ten.value, three.value)).toEqual({ ok: true, value: 7 });
    expect(subtractSparks(three.value, ten.value).ok).toBe(false);
    expect(addSparks(max.value, three.value).ok).toBe(false);
  });
});

describe('deterministic fixture ids', () => {
  it('uses valid distinct ids in tests', () => {
    expect(UUID_1).not.toBe(UUID_2);
    expect(isValidEntityId(UUID_2)).toBe(true);
  });
});
