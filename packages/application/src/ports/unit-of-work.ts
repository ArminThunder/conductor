import type { Result } from '../result';
import type { ApplicationError } from '../errors';

/**
 * Runs a use-case mutation atomically. Returning an Err rolls back every repository write
 * performed inside `work`; events must only be published after `run` resolves Ok.
 */
export interface UnitOfWorkPort {
  run<T>(work: () => Promise<Result<T, ApplicationError>>): Promise<Result<T, ApplicationError>>;
}
