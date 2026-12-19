import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

export const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

export function parseSafeInteger(value: number, field: string): Result<number, ValidationError> {
  if (!Number.isSafeInteger(value)) {
    return err(validationError(field, 'Expected a safe integer'));
  }
  return ok(value);
}

export function parseNonNegativeSafeInt(value: number, field: string): Result<number, ValidationError> {
  if (!Number.isSafeInteger(value) || value < 0) {
    return err(validationError(field, 'Expected a non-negative safe integer'));
  }
  return ok(value);
}

export function parsePositiveSafeInt(value: number, field: string): Result<number, ValidationError> {
  if (!Number.isSafeInteger(value) || value < 1) {
    return err(validationError(field, 'Expected a positive safe integer'));
  }
  return ok(value);
}

export function parseSignedSafeInt(value: number, field: string): Result<number, ValidationError> {
  if (!Number.isSafeInteger(value)) {
    return err(validationError(field, 'Expected a safe signed integer'));
  }
  return ok(value);
}
