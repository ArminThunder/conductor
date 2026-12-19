import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

export const ROLES = ['manager', 'developer'] as const;

export type Role = (typeof ROLES)[number];

export function parseRole(value: string): Result<Role, ValidationError> {
  if (value === 'manager' || value === 'developer') {
    return ok(value);
  }
  return err(validationError('role', 'Expected manager or developer'));
}
