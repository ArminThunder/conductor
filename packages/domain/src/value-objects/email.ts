import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

export type Email = string & { readonly __brand: 'Email' };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

export function parseEmail(value: string): Result<Email, ValidationError> {
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(normalized)) {
    return err(validationError('email', 'Expected a valid email address'));
  }
  return ok(normalized as Email);
}
