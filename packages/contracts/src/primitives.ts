import { z } from 'zod';

const ENTITY_ID_PATTERN =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9A-HJKMNP-TV-Z]{26})$/i;

const UTC_TIMESTAMP_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/;

export const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

export const IdSchema = z.string().regex(ENTITY_ID_PATTERN, 'Expected a non-empty UUID or ULID identifier');

export function isUtcTimestamp(value: string): boolean {
  const match = UTC_TIMESTAMP_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = match[7] === undefined ? 0 : Number(match[7]);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second &&
    date.getUTCMilliseconds() === ms
  );
}

export const TimestampSchema = z
  .string()
  .regex(UTC_TIMESTAMP_PATTERN, 'Expected an ISO-8601 UTC timestamp ending in Z')
  .refine(isUtcTimestamp, 'Expected a valid calendar timestamp');

export const NonNegativeIntSchema = z.number().int().min(0).max(MAX_SAFE_INTEGER);

export const PositiveIntSchema = z.number().int().min(1).max(MAX_SAFE_INTEGER);

export const SignedSafeIntSchema = z.number().int().min(-MAX_SAFE_INTEGER).max(MAX_SAFE_INTEGER);

export const VersionSchema = PositiveIntSchema;

export const XpAmountSchema = NonNegativeIntSchema;

export const SparkAmountSchema = NonNegativeIntSchema;

export const boundedString = (min: number, max: number): z.ZodString => z.string().min(min).max(max);
