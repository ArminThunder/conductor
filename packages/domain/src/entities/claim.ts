import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import {
  parseClaimId,
  parsePhaseId,
  parseUserId,
  type ClaimId,
  type PhaseId,
  type UserId,
} from '../value-objects/ids';
import { parseTimestamp } from '../value-objects/timestamp';

export const CLAIM_STATUSES = ['active', 'released', 'expired', 'completed'] as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export type ClosedClaimStatus = Exclude<ClaimStatus, 'active'>;

export interface Claim {
  readonly id: ClaimId;
  readonly phaseId: PhaseId;
  readonly developerId: UserId;
  readonly claimedAt: string;
  readonly leaseExpiresAt: string;
  readonly lastHeartbeatAt?: string;
  readonly releasedAt?: string;
  readonly status: ClaimStatus;
  readonly version: number;
}

export interface CreateClaimInput {
  readonly id: string;
  readonly phaseId: string;
  readonly developerId: string;
  readonly claimedAt: string;
  readonly leaseExpiresAt: string;
}

interface ClaimIdentity {
  readonly id: ClaimId;
  readonly phaseId: PhaseId;
  readonly developerId: UserId;
}

interface LeaseWindow {
  readonly claimedAt: string;
  readonly leaseExpiresAt: string;
}

function parseClaimIdentity(input: CreateClaimInput): Result<ClaimIdentity, ValidationError> {
  const id = parseClaimId(input.id);
  if (!id.ok) return err(id.error);
  const phaseId = parsePhaseId(input.phaseId);
  if (!phaseId.ok) return err(phaseId.error);
  const developerId = parseUserId(input.developerId);
  if (!developerId.ok) return err(developerId.error);
  return ok({ id: id.value, phaseId: phaseId.value, developerId: developerId.value });
}

function parseLeaseWindow(claimedAt: string, leaseExpiresAt: string): Result<LeaseWindow, ValidationError> {
  const claimed = parseTimestamp(claimedAt, 'claimedAt');
  if (!claimed.ok) return err(claimed.error);
  const expires = parseTimestamp(leaseExpiresAt, 'leaseExpiresAt');
  if (!expires.ok) return err(expires.error);
  if (Date.parse(expires.value) <= Date.parse(claimed.value)) {
    return err(validationError('leaseExpiresAt', 'Lease must expire after claim time'));
  }
  return ok({ claimedAt: claimed.value, leaseExpiresAt: expires.value });
}

export function createClaim(input: CreateClaimInput): Result<Claim, ValidationError> {
  const identity = parseClaimIdentity(input);
  if (!identity.ok) return identity;
  const window = parseLeaseWindow(input.claimedAt, input.leaseExpiresAt);
  if (!window.ok) return window;
  return ok(
    Object.freeze({
      ...identity.value,
      ...window.value,
      status: 'active' as const,
      version: 1,
    }),
  );
}

export function withClaimHeartbeat(
  claim: Claim,
  now: string,
  leaseExpiresAt: string,
): Result<Claim, ValidationError> {
  if (claim.status !== 'active') {
    return err(validationError('status', 'Only active claims can receive a heartbeat'));
  }
  const window = parseLeaseWindow(now, leaseExpiresAt);
  if (!window.ok) return window;
  return ok(
    Object.freeze({
      ...claim,
      lastHeartbeatAt: window.value.claimedAt,
      leaseExpiresAt: window.value.leaseExpiresAt,
      version: claim.version + 1,
    }),
  );
}

export function withClaimClosed(
  claim: Claim,
  status: ClosedClaimStatus,
  now: string,
): Result<Claim, ValidationError> {
  if (claim.status !== 'active') {
    return err(validationError('status', 'Only active claims can be closed'));
  }
  const parsedNow = parseTimestamp(now, 'now');
  if (!parsedNow.ok) return err(parsedNow.error);
  return ok(
    Object.freeze({
      ...claim,
      status,
      releasedAt: parsedNow.value,
      version: claim.version + 1,
    }),
  );
}
