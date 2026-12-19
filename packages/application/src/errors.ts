import {
  type ClaimConflictError as DomainClaimConflictError,
  type CycleError,
  type DependencyNotReadyError as DomainDependencyNotReadyError,
  type DomainError,
  type InvalidTransitionError as DomainInvalidTransitionError,
  type LeaseExpiredError as DomainLeaseExpiredError,
  type ValidationError,
} from '@conductor/domain';

export const APPLICATION_ERROR_CODES = [
  'validation_failed',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'claim_conflict',
  'lease_expired',
  'invalid_transition',
  'dependency_not_ready',
  'rate_limited',
  'quota_exhausted',
  'provider_unavailable',
  'internal_error',
] as const;

export type ApplicationErrorCode = (typeof APPLICATION_ERROR_CODES)[number];

export interface ErrorDetail {
  readonly path: string;
  readonly message: string;
}

interface ApplicationErrorBase {
  readonly message: string;
  readonly details?: readonly ErrorDetail[];
}

export interface ValidationFailedError extends ApplicationErrorBase {
  readonly code: 'validation_failed';
  readonly field?: string;
}

export interface UnauthenticatedError extends ApplicationErrorBase {
  readonly code: 'unauthenticated';
}

export interface ForbiddenError extends ApplicationErrorBase {
  readonly code: 'forbidden';
}

export interface NotFoundError extends ApplicationErrorBase {
  readonly code: 'not_found';
  readonly resource?: string;
}

export interface ConflictError extends ApplicationErrorBase {
  readonly code: 'conflict';
}

export interface ClaimConflictError extends ApplicationErrorBase {
  readonly code: 'claim_conflict';
  readonly phaseId?: string;
}

export interface LeaseExpiredError extends ApplicationErrorBase {
  readonly code: 'lease_expired';
  readonly leaseExpiresAt?: string;
}

export interface InvalidTransitionError extends ApplicationErrorBase {
  readonly code: 'invalid_transition';
  readonly from?: string;
  readonly command?: string;
}

export interface DependencyNotReadyError extends ApplicationErrorBase {
  readonly code: 'dependency_not_ready';
  readonly phaseId?: string;
  readonly unresolved?: readonly string[];
}

export interface RateLimitedError extends ApplicationErrorBase {
  readonly code: 'rate_limited';
  readonly retryAfterSeconds?: number;
}

export interface QuotaExhaustedError extends ApplicationErrorBase {
  readonly code: 'quota_exhausted';
}

export interface ProviderUnavailableError extends ApplicationErrorBase {
  readonly code: 'provider_unavailable';
}

export interface InternalError extends ApplicationErrorBase {
  readonly code: 'internal_error';
}

export type ApplicationError =
  | ValidationFailedError
  | UnauthenticatedError
  | ForbiddenError
  | NotFoundError
  | ConflictError
  | ClaimConflictError
  | LeaseExpiredError
  | InvalidTransitionError
  | DependencyNotReadyError
  | RateLimitedError
  | QuotaExhaustedError
  | ProviderUnavailableError
  | InternalError;

export function validationFailed(message: string, field?: string): ValidationFailedError {
  return field === undefined
    ? { code: 'validation_failed', message }
    : { code: 'validation_failed', message, field };
}

export function unauthenticated(message = 'Authentication required'): UnauthenticatedError {
  return { code: 'unauthenticated', message };
}

export function forbidden(message = 'You do not have permission to perform this action'): ForbiddenError {
  return { code: 'forbidden', message };
}

export function notFound(resource: string, id?: string): NotFoundError {
  return id === undefined
    ? { code: 'not_found', message: `${resource} not found`, resource }
    : { code: 'not_found', message: `${resource} ${id} not found`, resource };
}

export function conflict(message: string): ConflictError {
  return { code: 'conflict', message };
}

export function claimConflict(
  phaseId?: string,
  message = 'Phase already has an active claim',
): ClaimConflictError {
  return phaseId === undefined
    ? { code: 'claim_conflict', message }
    : { code: 'claim_conflict', message, phaseId };
}

export function leaseExpired(
  leaseExpiresAt?: string,
  message = 'Claim lease is missing or expired',
): LeaseExpiredError {
  return leaseExpiresAt === undefined
    ? { code: 'lease_expired', message }
    : { code: 'lease_expired', message, leaseExpiresAt };
}

export function invalidTransition(message: string, from?: string, command?: string): InvalidTransitionError {
  return {
    code: 'invalid_transition',
    message,
    ...(from === undefined ? {} : { from }),
    ...(command === undefined ? {} : { command }),
  };
}

export function dependencyNotReady(phaseId: string, unresolved: readonly string[]): DependencyNotReadyError {
  return {
    code: 'dependency_not_ready',
    message: `Phase ${phaseId} has unmet dependencies: ${unresolved.join(', ')}`,
    phaseId,
    unresolved,
  };
}

export function rateLimited(message = 'Too many requests', retryAfterSeconds?: number): RateLimitedError {
  return retryAfterSeconds === undefined
    ? { code: 'rate_limited', message }
    : { code: 'rate_limited', message, retryAfterSeconds };
}

export function quotaExhausted(message = 'No usable AI quota remains'): QuotaExhaustedError {
  return { code: 'quota_exhausted', message };
}

export function providerUnavailable(message = 'Upstream provider is unavailable'): ProviderUnavailableError {
  return { code: 'provider_unavailable', message };
}

export function internalError(message = 'Unexpected internal error'): InternalError {
  return { code: 'internal_error', message };
}

function mapValidation(error: ValidationError): ValidationFailedError {
  return validationFailed(error.message, error.field);
}

function mapInvalidTransition(error: DomainInvalidTransitionError): ApplicationError {
  return invalidTransition(error.message, error.from, error.command);
}

function mapCycle(error: CycleError): ApplicationError {
  return {
    code: 'validation_failed',
    message: error.message,
    field: 'dependsOn',
    details: [{ path: 'dependsOn', message: error.message }],
  };
}

function mapDependencyNotReady(error: DomainDependencyNotReadyError): ApplicationError {
  return dependencyNotReady(error.phaseId, error.unresolved);
}

function mapClaimConflict(error: DomainClaimConflictError): ApplicationError {
  return claimConflict(error.phaseId, error.message);
}

function mapLeaseExpired(error: DomainLeaseExpiredError): ApplicationError {
  return leaseExpired(error.leaseExpiresAt, error.message);
}

/** Maps a domain error (data, never thrown) to a safe application error. */
export function toApplicationError(error: DomainError): ApplicationError {
  switch (error.code) {
    case 'validation_failed':
      return mapValidation(error);
    case 'invalid_transition':
      return mapInvalidTransition(error);
    case 'dependency_cycle':
      return mapCycle(error);
    case 'dependency_not_ready':
      return mapDependencyNotReady(error);
    case 'claim_conflict':
      return mapClaimConflict(error);
    case 'lease_expired':
      return mapLeaseExpired(error);
    case 'forbidden':
      return forbidden(error.message);
  }
}

export function isApplicationErrorCode(error: ApplicationError, code: ApplicationErrorCode): boolean {
  return error.code === code;
}
