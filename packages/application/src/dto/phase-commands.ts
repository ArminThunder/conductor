import type { Claim, ClaimId, Phase, PhaseId, UserId } from '@conductor/domain';

import type { Actor } from './actor';

export interface ClaimPhaseCommand {
  readonly actor: Actor;
  readonly phaseId: string;
}

export interface ClaimPhaseOutput {
  readonly phase: Phase;
  readonly claim: Claim;
  readonly leaseExpiresAt: string;
}

export interface HeartbeatClaimCommand {
  readonly actor: Actor;
  readonly phaseId: string;
}

export interface HeartbeatClaimOutput {
  readonly phase: Phase;
  readonly claim: Claim;
  readonly leaseExpiresAt: string;
}

export interface ReleaseClaimCommand {
  readonly actor: Actor;
  readonly phaseId: string;
}

export interface ReleaseClaimOutput {
  readonly phase: Phase;
  readonly claim: Claim;
}

export interface StartPhaseCommand {
  readonly actor: Actor;
  readonly phaseId: string;
}

export interface StartPhaseOutput {
  readonly phase: Phase;
}

export interface SubmitForReviewCommand {
  readonly actor: Actor;
  readonly phaseId: string;
  readonly summary: string;
  readonly branch: string;
  readonly prUrl: string;
}

export interface SubmitForReviewOutput {
  readonly phase: Phase;
}

export interface ApprovePhaseCommand {
  readonly actor: Actor;
  readonly phaseId: string;
  readonly comment?: string;
}

export interface ApprovePhaseOutput {
  readonly phase: Phase;
  readonly claim?: Claim;
}

export interface RejectPhaseCommand {
  readonly actor: Actor;
  readonly phaseId: string;
  readonly reason: string;
}

export interface RejectPhaseOutput {
  readonly phase: Phase;
}

export interface BlockPhaseCommand {
  readonly actor: Actor;
  readonly phaseId: string;
  readonly reason: string;
}

export interface BlockPhaseOutput {
  readonly phase: Phase;
}

export interface UnblockPhaseCommand {
  readonly actor: Actor;
  readonly phaseId: string;
}

export interface UnblockPhaseOutput {
  readonly phase: Phase;
}

export type AbandonStaleClaimCommand = Readonly<Record<string, never>>;

export interface AbandonedClaim {
  readonly phaseId: PhaseId;
  readonly claimId: ClaimId;
  readonly developerId: UserId;
  readonly abandonedAt: string;
}

export interface AbandonStaleClaimOutput {
  readonly abandoned: readonly AbandonedClaim[];
}
