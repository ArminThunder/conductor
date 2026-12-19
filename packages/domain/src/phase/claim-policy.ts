import {
  claimConflictError,
  dependencyNotReadyError,
  forbiddenError,
  invalidTransitionError,
  leaseExpiredError,
  type DomainError,
} from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import type { Claim } from '../entities/claim';
import type { Phase } from '../entities/phase';
import type { PhaseId, UserId } from '../value-objects/ids';
import { parsePositiveSafeInt } from '../value-objects/numbers';
import type { PhaseStatus } from '../value-objects/phase-status';
import type { Role } from '../value-objects/role';
import { addMilliseconds, parseTimestamp } from '../value-objects/timestamp';

export interface ClaimContext {
  readonly actorId: UserId;
  readonly actorRole: Role;
  readonly unresolvedDependencies: readonly PhaseId[];
  readonly activeClaim?: Claim;
}

export interface ClaimAuthorization {
  readonly leaseExpiresAt: string;
}

function validateDeveloperRole(role: Role): Result<void, DomainError> {
  if (role !== 'developer') {
    return err(forbiddenError('Only developers can claim phases'));
  }
  return ok(undefined);
}

function validateActiveClaimConflict(
  phaseId: PhaseId,
  activeClaim: Claim | undefined,
  now: string,
): Result<void, DomainError> {
  if (activeClaim?.status !== 'active') return ok(undefined);
  if (Date.parse(activeClaim.leaseExpiresAt) > Date.parse(now)) {
    return err(claimConflictError(phaseId));
  }
  return err(leaseExpiredError(activeClaim.leaseExpiresAt));
}

function validateClaimableStatus(status: PhaseStatus): Result<void, DomainError> {
  if (status === 'published' || status === 'abandoned') return ok(undefined);
  return err(invalidTransitionError(status, 'Claim'));
}

function validateDependencies(
  phaseId: PhaseId,
  unresolvedDependencies: readonly PhaseId[],
): Result<void, DomainError> {
  if (unresolvedDependencies.length === 0) return ok(undefined);
  return err(dependencyNotReadyError(phaseId, unresolvedDependencies));
}

function computeLeaseExpiry(now: string, leaseDurationMs: number): Result<string, DomainError> {
  const duration = parsePositiveSafeInt(leaseDurationMs, 'leaseDurationMs');
  if (!duration.ok) return err(duration.error);
  const deadline = addMilliseconds(now, duration.value, 'now');
  if (!deadline.ok) return err(deadline.error);
  return ok(deadline.value);
}

export function validateClaim(
  phase: Phase,
  context: ClaimContext,
  now: string,
  leaseDurationMs: number,
): Result<ClaimAuthorization, DomainError> {
  const role = validateDeveloperRole(context.actorRole);
  if (!role.ok) return role;
  const parsedNow = parseTimestamp(now, 'now');
  if (!parsedNow.ok) return err(parsedNow.error);
  const conflict = validateActiveClaimConflict(phase.id, context.activeClaim, parsedNow.value);
  if (!conflict.ok) return conflict;
  const status = validateClaimableStatus(phase.status);
  if (!status.ok) return status;
  const dependencies = validateDependencies(phase.id, context.unresolvedDependencies);
  if (!dependencies.ok) return dependencies;
  const expiry = computeLeaseExpiry(parsedNow.value, leaseDurationMs);
  if (!expiry.ok) return expiry;
  return ok(Object.freeze({ leaseExpiresAt: expiry.value }));
}

export function validateClaimOwnership(
  claim: Claim,
  actorId: UserId,
  now: string,
): Result<Claim, DomainError> {
  const parsedNow = parseTimestamp(now, 'now');
  if (!parsedNow.ok) return err(parsedNow.error);
  if (claim.developerId !== actorId) {
    return err(forbiddenError('Only the claim owner can act on this claim'));
  }
  if (claim.status !== 'active') {
    return err(invalidTransitionError(claim.status, 'UseClaim'));
  }
  if (Date.parse(parsedNow.value) >= Date.parse(claim.leaseExpiresAt)) {
    return err(leaseExpiredError(claim.leaseExpiresAt));
  }
  return ok(claim);
}
