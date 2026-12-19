import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import { MAX_SAFE_INTEGER, parseNonNegativeSafeInt } from './numbers';

export type SparkAmount = number & { readonly __brand: 'SparkAmount' };

export function parseSparkAmount(value: number, field = 'sparks'): Result<SparkAmount, ValidationError> {
  const parsed = parseNonNegativeSafeInt(value, field);
  if (!parsed.ok) return parsed;
  return ok(parsed.value as SparkAmount);
}

export function addSparks(a: SparkAmount, b: SparkAmount): Result<SparkAmount, ValidationError> {
  if (a > MAX_SAFE_INTEGER - b) {
    return err(validationError('sparks', 'Sparks arithmetic overflow'));
  }
  return ok((a + b) as SparkAmount);
}

export function subtractSparks(a: SparkAmount, b: SparkAmount): Result<SparkAmount, ValidationError> {
  if (b > a) {
    return err(validationError('sparks', 'Sparks balance cannot go negative'));
  }
  return ok((a - b) as SparkAmount);
}
