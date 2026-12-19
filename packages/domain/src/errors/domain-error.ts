export const DOMAIN_ERROR_CODES = [
  'validation_failed',
  'invalid_transition',
  'dependency_cycle',
  'dependency_not_ready',
  'claim_conflict',
  'lease_expired',
  'forbidden',
] as const;

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

export interface ValidationError {
  readonly code: 'validation_failed';
  readonly message: string;
  readonly field: string;
}

export interface InvalidTransitionError {
  readonly code: 'invalid_transition';
  readonly message: string;
  readonly from: string;
  readonly command: string;
}

export interface CycleError {
  readonly code: 'dependency_cycle';
  readonly message: string;
  readonly cycle: readonly string[];
}

export interface DependencyNotReadyError {
  readonly code: 'dependency_not_ready';
  readonly message: string;
  readonly phaseId: string;
  readonly unresolved: readonly string[];
}

export interface ClaimConflictError {
  readonly code: 'claim_conflict';
  readonly message: string;
  readonly phaseId: string;
}

export interface LeaseExpiredError {
  readonly code: 'lease_expired';
  readonly message: string;
  readonly leaseExpiresAt: string;
}

export interface ForbiddenError {
  readonly code: 'forbidden';
  readonly message: string;
}

export type DomainError =
  | ValidationError
  | InvalidTransitionError
  | CycleError
  | DependencyNotReadyError
  | ClaimConflictError
  | LeaseExpiredError
  | ForbiddenError;

export function validationError(field: string, message: string): ValidationError {
  return { code: 'validation_failed', field, message };
}

export function invalidTransitionError(from: string, command: string): InvalidTransitionError {
  return {
    code: 'invalid_transition',
    message: `Cannot ${command} a phase in ${from} state`,
    from,
    command,
  };
}

export function cycleError(cycle: readonly string[]): CycleError {
  return {
    code: 'dependency_cycle',
    message: `Dependency cycle detected: ${cycle.join(' -> ')}`,
    cycle,
  };
}

export function dependencyNotReadyError(
  phaseId: string,
  unresolved: readonly string[],
): DependencyNotReadyError {
  return {
    code: 'dependency_not_ready',
    message: `Phase ${phaseId} has unmet dependencies: ${unresolved.join(', ')}`,
    phaseId,
    unresolved,
  };
}

export function claimConflictError(phaseId: string): ClaimConflictError {
  return {
    code: 'claim_conflict',
    message: `Phase ${phaseId} already has an active claim`,
    phaseId,
  };
}

export function leaseExpiredError(leaseExpiresAt: string): LeaseExpiredError {
  return {
    code: 'lease_expired',
    message: `Claim lease expired at ${leaseExpiresAt}`,
    leaseExpiresAt,
  };
}

export function forbiddenError(message: string): ForbiddenError {
  return { code: 'forbidden', message };
}
