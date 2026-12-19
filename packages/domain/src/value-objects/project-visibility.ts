import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

export const PROJECT_VISIBILITIES = ['public', 'invite_only', 'private'] as const;

export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export function parseProjectVisibility(value: string): Result<ProjectVisibility, ValidationError> {
  if ((PROJECT_VISIBILITIES as readonly string[]).includes(value)) {
    return ok(value as ProjectVisibility);
  }
  return err(validationError('visibility', 'Expected public, invite_only or private'));
}
