import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

const UTC_TIMESTAMP_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/;
const MIN_TIMESTAMP_MS = Date.parse('0000-01-01T00:00:00.000Z');
const MAX_TIMESTAMP_MS = Date.UTC(9999, 11, 31, 23, 59, 59, 999);

export function isUtcTimestamp(value: string): boolean {
  const match = UTC_TIMESTAMP_PATTERN.exec(value);
  if (!match) return false;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return false;
  const date = new Date(parsed);
  return (
    date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() === Number(match[2]) - 1 &&
    date.getUTCDate() === Number(match[3]) &&
    date.getUTCHours() === Number(match[4]) &&
    date.getUTCMinutes() === Number(match[5]) &&
    date.getUTCSeconds() === Number(match[6]) &&
    date.getUTCMilliseconds() === (match[7] === undefined ? 0 : Number(match[7]))
  );
}

export function parseTimestamp(value: string, field = 'timestamp'): Result<string, ValidationError> {
  if (!isUtcTimestamp(value)) {
    return err(validationError(field, 'Expected an ISO-8601 UTC timestamp ending in Z'));
  }
  return ok(value);
}

export function addMilliseconds(
  timestamp: string,
  deltaMs: number,
  field = 'timestamp',
): Result<string, ValidationError> {
  const parsed = parseTimestamp(timestamp, field);
  if (!parsed.ok) return parsed;
  if (!Number.isSafeInteger(deltaMs)) {
    return err(validationError('deltaMs', 'Expected a safe integer'));
  }
  const next = Date.parse(timestamp) + deltaMs;
  if (next > MAX_TIMESTAMP_MS || next < MIN_TIMESTAMP_MS) {
    return err(validationError('deltaMs', 'Timestamp arithmetic overflow'));
  }
  return ok(new Date(next).toISOString());
}
