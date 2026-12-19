import type { ClaimId, PhaseId, UserId } from '../value-objects/ids';
import { createDomainEvent, type DomainEventEnvelope, type EventMeta } from './envelope';

export interface PhasesPublishedPayload {
  readonly phaseIds: readonly PhaseId[];
}

export type PhasesPublishedEvent = DomainEventEnvelope<'phase.published', PhasesPublishedPayload>;
export type PhasePublishedEvent = PhasesPublishedEvent;

export function createPhasePublishedEvent(
  meta: EventMeta,
  payload: PhasesPublishedPayload,
): PhasesPublishedEvent {
  const phaseIds = Object.freeze([...payload.phaseIds]);
  return createDomainEvent('phase.published', meta, Object.freeze({ phaseIds }));
}

export interface PhaseClaimedPayload {
  readonly phaseId: PhaseId;
  readonly claimId: ClaimId;
  readonly developerId: UserId;
  readonly leaseExpiresAt: string;
}

export type PhaseClaimedEvent = DomainEventEnvelope<'phase.claimed', PhaseClaimedPayload>;

export function createPhaseClaimedEvent(meta: EventMeta, payload: PhaseClaimedPayload): PhaseClaimedEvent {
  return createDomainEvent('phase.claimed', meta, payload);
}

export interface ClaimHeartbeatRecordedPayload {
  readonly phaseId: PhaseId;
  readonly claimId: ClaimId;
  readonly developerId: UserId;
  readonly leaseExpiresAt: string;
}

export type ClaimHeartbeatRecordedEvent = DomainEventEnvelope<
  'claim.heartbeat_recorded',
  ClaimHeartbeatRecordedPayload
>;

export function createClaimHeartbeatRecordedEvent(
  meta: EventMeta,
  payload: ClaimHeartbeatRecordedPayload,
): ClaimHeartbeatRecordedEvent {
  return createDomainEvent('claim.heartbeat_recorded', meta, payload);
}

export interface PhaseStartedPayload {
  readonly phaseId: PhaseId;
  readonly developerId: UserId;
}

export type PhaseStartedEvent = DomainEventEnvelope<'phase.started', PhaseStartedPayload>;

export function createPhaseStartedEvent(meta: EventMeta, payload: PhaseStartedPayload): PhaseStartedEvent {
  return createDomainEvent('phase.started', meta, payload);
}

export interface PhaseSubmittedPayload {
  readonly phaseId: PhaseId;
  readonly developerId: UserId;
  readonly summary: string;
  readonly branch: string;
  readonly prUrl: string;
}

export type PhaseSubmittedEvent = DomainEventEnvelope<'phase.submitted', PhaseSubmittedPayload>;
export type PhaseSubmittedForReviewEvent = PhaseSubmittedEvent;

export function createPhaseSubmittedEvent(
  meta: EventMeta,
  payload: PhaseSubmittedPayload,
): PhaseSubmittedEvent {
  return createDomainEvent('phase.submitted', meta, payload);
}

export interface PhaseApprovedPayload {
  readonly phaseId: PhaseId;
  readonly managerId: UserId;
  readonly comment?: string;
}

export type PhaseApprovedEvent = DomainEventEnvelope<'phase.approved', PhaseApprovedPayload>;

export function createPhaseApprovedEvent(meta: EventMeta, payload: PhaseApprovedPayload): PhaseApprovedEvent {
  const core = { phaseId: payload.phaseId, managerId: payload.managerId };
  const frozenPayload = payload.comment === undefined ? core : { ...core, comment: payload.comment };
  return createDomainEvent('phase.approved', meta, frozenPayload);
}

export interface PhaseRejectedPayload {
  readonly phaseId: PhaseId;
  readonly managerId: UserId;
  readonly reason: string;
}

export type PhaseRejectedEvent = DomainEventEnvelope<'phase.rejected', PhaseRejectedPayload>;

export function createPhaseRejectedEvent(meta: EventMeta, payload: PhaseRejectedPayload): PhaseRejectedEvent {
  return createDomainEvent('phase.rejected', meta, payload);
}

export interface PhaseBlockedPayload {
  readonly phaseId: PhaseId;
  readonly actorId: UserId;
  readonly reason: string;
}

export type PhaseBlockedEvent = DomainEventEnvelope<'phase.blocked', PhaseBlockedPayload>;

export function createPhaseBlockedEvent(meta: EventMeta, payload: PhaseBlockedPayload): PhaseBlockedEvent {
  return createDomainEvent('phase.blocked', meta, payload);
}

export interface PhaseUnblockedPayload {
  readonly phaseId: PhaseId;
  readonly actorId: UserId;
}

export type PhaseUnblockedEvent = DomainEventEnvelope<'phase.unblocked', PhaseUnblockedPayload>;

export function createPhaseUnblockedEvent(
  meta: EventMeta,
  payload: PhaseUnblockedPayload,
): PhaseUnblockedEvent {
  return createDomainEvent('phase.unblocked', meta, payload);
}

export interface PhaseReleasedPayload {
  readonly phaseId: PhaseId;
  readonly claimId: ClaimId;
  readonly developerId: UserId;
}

export type PhaseReleasedEvent = DomainEventEnvelope<'phase.released', PhaseReleasedPayload>;

export function createPhaseReleasedEvent(meta: EventMeta, payload: PhaseReleasedPayload): PhaseReleasedEvent {
  return createDomainEvent('phase.released', meta, payload);
}

export interface PhaseAbandonedPayload {
  readonly phaseId: PhaseId;
  readonly claimId: ClaimId;
  readonly developerId: UserId;
}

export type PhaseAbandonedEvent = DomainEventEnvelope<'phase.abandoned', PhaseAbandonedPayload>;

export function createPhaseAbandonedEvent(
  meta: EventMeta,
  payload: PhaseAbandonedPayload,
): PhaseAbandonedEvent {
  return createDomainEvent('phase.abandoned', meta, payload);
}
