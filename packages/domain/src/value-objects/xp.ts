import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import { MAX_SAFE_INTEGER, parseNonNegativeSafeInt } from './numbers';

export type XpAmount = number & { readonly __brand: 'XpAmount' };

export function parseXpAmount(value: number, field = 'xp'): Result<XpAmount, ValidationError> {
  const parsed = parseNonNegativeSafeInt(value, field);
  if (!parsed.ok) return parsed;
  return ok(parsed.value as XpAmount);
}

export function addXp(a: XpAmount, b: XpAmount): Result<XpAmount, ValidationError> {
  if (a > MAX_SAFE_INTEGER - b) {
    return err(validationError('xp', 'XP arithmetic overflow'));
  }
  return ok((a + b) as XpAmount);
}

export function subtractXp(a: XpAmount, b: XpAmount): Result<XpAmount, ValidationError> {
  if (b > a) {
    return err(validationError('xp', 'XP balance cannot go negative'));
  }
  return ok((a - b) as XpAmount);
}
