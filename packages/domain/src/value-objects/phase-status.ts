import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

export const PHASE_STATUSES = [
  'draft',
  'published',
  'claimed',
  'in_progress',
  'in_review',
  'done',
  'blocked',
  'abandoned',
] as const;

export type PhaseStatus = (typeof PHASE_STATUSES)[number];

export function parsePhaseStatus(value: string): Result<PhaseStatus, ValidationError> {
  if ((PHASE_STATUSES as readonly string[]).includes(value)) {
    return ok(value as PhaseStatus);
  }
  return err(validationError('status', 'Expected a known phase status'));
}
