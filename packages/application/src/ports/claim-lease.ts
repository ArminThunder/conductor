import type { ClaimId, PhaseId, UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';

export interface ClaimLease {
  readonly claimId: ClaimId;
  readonly phaseId: PhaseId;
  readonly developerId: UserId;
  readonly acquiredAt: Date;
  readonly expiresAt: Date;
}

/**
 * Atomic lease store for phase claims. `now` is injected on every call so adapters stay
 * deterministic and Durable Object / database clocks agree with the application ClockPort.
 */
export interface ClaimLeasePort {
  acquire(
    phaseId: PhaseId,
    developerId: UserId,
    ttlMs: number,
    now: Date,
  ): Promise<Result<ClaimLease, ApplicationError>>;
  renew(
    claimId: ClaimId,
    developerId: UserId,
    ttlMs: number,
    now: Date,
  ): Promise<Result<ClaimLease, ApplicationError>>;
  release(claimId: ClaimId, actorId: UserId, now: Date): Promise<Result<void, ApplicationError>>;
  inspect(phaseId: PhaseId): Promise<Result<ClaimLease | null, ApplicationError>>;
  sweepExpired(now: Date): Promise<Result<readonly ClaimLease[], ApplicationError>>;
}
