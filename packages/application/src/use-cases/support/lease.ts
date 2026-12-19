import type { ApplicationError } from '../../errors';
import type { Result } from '../../result';
import { validateLeaseDuration } from './workflow';

export const DEFAULT_CLAIM_LEASE_MS = 15 * 60 * 1000;

export function resolveLeaseDuration(leaseDurationMs?: number): Result<number, ApplicationError> {
  return validateLeaseDuration(leaseDurationMs ?? DEFAULT_CLAIM_LEASE_MS);
}
