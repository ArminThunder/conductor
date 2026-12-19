import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 80;

export function parseBoundedText(
  value: string,
  field: string,
  minLength: number,
  maxLength: number,
): Result<string, ValidationError> {
  const trimmed = value.trim();
  if (trimmed.length < minLength) {
    return err(validationError(field, `Expected at least ${String(minLength)} characters`));
  }
  if (trimmed.length > maxLength) {
    return err(validationError(field, `Expected at most ${String(maxLength)} characters`));
  }
  return ok(trimmed);
}

export function parseSlug(value: string, field = 'slug'): Result<string, ValidationError> {
  if (value.length === 0 || value.length > MAX_SLUG_LENGTH || !SLUG_PATTERN.test(value)) {
    return err(validationError(field, 'Expected a lowercase slug'));
  }
  return ok(value);
}
