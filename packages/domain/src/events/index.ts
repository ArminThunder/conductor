export {
  EVENT_SCHEMA_VERSION,
  createDomainEvent,
  type DomainEventEnvelope,
  type EventMeta,
} from './envelope';
export {
  createProjectCreatedEvent,
  type ProjectCreatedEvent,
  type ProjectCreatedPayload,
} from './project-events';
export {
  createClaimHeartbeatRecordedEvent,
  createPhaseAbandonedEvent,
  createPhaseApprovedEvent,
  createPhaseBlockedEvent,
  createPhaseClaimedEvent,
  createPhasePublishedEvent,
  createPhaseReleasedEvent,
  createPhaseRejectedEvent,
  createPhaseStartedEvent,
  createPhaseSubmittedEvent,
  createPhaseUnblockedEvent,
  type ClaimHeartbeatRecordedEvent,
  type ClaimHeartbeatRecordedPayload,
  type PhaseAbandonedEvent,
  type PhaseAbandonedPayload,
  type PhaseApprovedEvent,
  type PhaseApprovedPayload,
  type PhaseBlockedEvent,
  type PhaseBlockedPayload,
  type PhaseClaimedEvent,
  type PhaseClaimedPayload,
  type PhasePublishedEvent,
  type PhaseReleasedEvent,
  type PhaseReleasedPayload,
  type PhaseRejectedEvent,
  type PhaseRejectedPayload,
  type PhaseStartedEvent,
  type PhaseStartedPayload,
  type PhaseSubmittedEvent,
  type PhaseSubmittedForReviewEvent,
  type PhaseSubmittedPayload,
  type PhaseUnblockedEvent,
  type PhaseUnblockedPayload,
  type PhasesPublishedEvent,
  type PhasesPublishedPayload,
} from './phase-events';
export {
  createGiftSentEvent,
  createSparksTransferredEvent,
  createXpAwardedEvent,
  type GiftSentEvent,
  type GiftSentPayload,
  type SparksTransferredEvent,
  type SparksTransferredPayload,
  type XpAwardedEvent,
  type XpAwardedPayload,
} from './gamification-events';
import type { ProjectCreatedEvent } from './project-events';
import type { PhasesPublishedEvent } from './phase-events';
import type {
  ClaimHeartbeatRecordedEvent,
  PhaseAbandonedEvent,
  PhaseApprovedEvent,
  PhaseBlockedEvent,
  PhaseClaimedEvent,
  PhaseReleasedEvent,
  PhaseRejectedEvent,
  PhaseStartedEvent,
  PhaseSubmittedEvent,
  PhaseUnblockedEvent,
} from './phase-events';
import type { GiftSentEvent, SparksTransferredEvent, XpAwardedEvent } from './gamification-events';

export type DomainEvent =
  | ProjectCreatedEvent
  | PhasesPublishedEvent
  | PhaseClaimedEvent
  | ClaimHeartbeatRecordedEvent
  | PhaseStartedEvent
  | PhaseSubmittedEvent
  | PhaseApprovedEvent
  | PhaseRejectedEvent
  | PhaseBlockedEvent
  | PhaseUnblockedEvent
  | PhaseReleasedEvent
  | PhaseAbandonedEvent
  | GiftSentEvent
  | XpAwardedEvent
  | SparksTransferredEvent;
