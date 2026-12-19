import type { DomainError } from '@conductor/domain';

import { toApplicationError, type ApplicationError } from '../../errors';
import { err, ok, type Result } from '../../result';

export function fromDomain<T>(
  result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: DomainError },
): Result<T, ApplicationError> {
  return result.ok ? ok(result.value) : err(toApplicationError(result.error));
}
