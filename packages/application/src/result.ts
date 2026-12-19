/**
 * Application re-exports of the shared Result union owned by the domain layer.
 * Use cases return `Result<T, ApplicationError>` for expected failures.
 */
export { err, flatMap, isErr, isOk, map, ok, type Err, type Ok, type Result } from '@conductor/domain';
