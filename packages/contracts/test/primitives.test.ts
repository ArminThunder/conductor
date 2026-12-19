import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  IdSchema,
  isUtcTimestamp,
  MAX_SAFE_INTEGER,
  NonNegativeIntSchema,
  PositiveIntSchema,
  SignedSafeIntSchema,
  TimestampSchema,
} from '../src/primitives';
import { expectParses, expectRejects, ids } from './fixtures';

describe('contract primitives', () => {
  it('accepts UUID and ULID identifiers', () => {
    expect(expectParses(IdSchema, ids.user)).toBe(ids.user);
    expect(expectParses(IdSchema, '01ARZ3NDEKTSV4RRFFQ69G5FAV')).toBe('01ARZ3NDEKTSV4RRFFQ69G5FAV');
    expect(expectParses(IdSchema, '01arz3ndektsv4rrffq69g5fav')).toBe('01arz3ndektsv4rrffq69g5fav');
  });

  it.each(['', 'not-an-id', '1234', '01ARZ3NDEKTSV4RRFFQ69G5FAI', '12345678-1234-1234-1234-123456789012'])(
    'rejects invalid identifier %s with a readable message',
    (value) => {
      expectRejects(IdSchema, value);
      const message = IdSchema.safeParse(value).error?.issues[0]?.message ?? '';
      expect(message).toContain('UUID or ULID');
    },
  );

  it('accepts ISO-8601 UTC timestamps with or without milliseconds', () => {
    expect(expectParses(TimestampSchema, '2026-12-19T10:00:00Z')).toBe('2026-12-19T10:00:00Z');
    expect(expectParses(TimestampSchema, '2026-12-19T10:00:00.123Z')).toBe('2026-12-19T10:00:00.123Z');
    expect(isUtcTimestamp('2024-02-29T23:59:59.999Z')).toBe(true);
  });

  it.each([
    '2026-12-19T10:00:00+00:00',
    '2026-12-19T10:00:00.000',
    '2026-02-30T10:00:00Z',
    '2026-13-01T10:00:00Z',
    '2026-12-19T24:00:00Z',
    'not-a-timestamp',
  ])('rejects invalid timestamp %s', (value) => {
    expectRejects(TimestampSchema, value);
    expect(isUtcTimestamp(value)).toBe(false);
  });

  it('enforces integer bounds for amounts and versions', () => {
    expect(expectParses(NonNegativeIntSchema, 0)).toBe(0);
    expect(expectParses(NonNegativeIntSchema, MAX_SAFE_INTEGER)).toBe(MAX_SAFE_INTEGER);
    expect(expectParses(PositiveIntSchema, 1)).toBe(1);
    expect(expectParses(SignedSafeIntSchema, -MAX_SAFE_INTEGER)).toBe(-MAX_SAFE_INTEGER);
    for (const value of [-1, 1.5, MAX_SAFE_INTEGER + 1, Number.POSITIVE_INFINITY]) {
      expectRejects(NonNegativeIntSchema, value);
    }
    expectRejects(PositiveIntSchema, 0);
    expectRejects(SignedSafeIntSchema, MAX_SAFE_INTEGER + 1);
  });

  it('serializes primitives as JSON schema', () => {
    const jsonSchema = z.toJSONSchema(TimestampSchema);
    expect(jsonSchema).toMatchObject({ type: 'string' });
  });
});
