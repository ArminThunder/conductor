import { z } from 'zod';

import { GiftKindSchema } from './gift';
import {
  boundedString,
  IdSchema,
  PositiveIntSchema,
  SparkAmountSchema,
  TimestampSchema,
  XpAmountSchema,
} from './primitives';
import { ProjectVisibilitySchema } from './project';

export const DOMAIN_EVENT_TYPES = [
  'project.created',
  'phase.published',
  'phase.claimed',
  'claim.heartbeat_recorded',
  'phase.started',
  'phase.submitted',
  'phase.approved',
  'phase.rejected',
  'phase.blocked',
  'phase.unblocked',
  'phase.released',
  'phase.abandoned',
  'gift.sent',
  'xp.awarded',
  'sparks.transferred',
] as const;

const envelopeFields = {
  id: IdSchema,
  schemaVersion: z.literal(1),
  aggregateId: IdSchema,
  occurredAt: TimestampSchema,
};

function eventSchema<TType extends string, TPayload extends z.ZodRawShape>(type: TType, payload: TPayload) {
  return z
    .object({
      ...envelopeFields,
      type: z.literal(type),
      payload: z.object(payload).strict(),
    })
    .strict();
}

export const ProjectCreatedEventSchema = eventSchema('project.created', {
  managerId: IdSchema,
  title: boundedString(1, 120),
  visibility: ProjectVisibilitySchema,
});

export const PhasePublishedEventSchema = eventSchema('phase.published', {
  phaseIds: z.array(IdSchema).min(1).max(200),
});

export const PhaseClaimedEventSchema = eventSchema('phase.claimed', {
  phaseId: IdSchema,
  claimId: IdSchema,
  developerId: IdSchema,
  leaseExpiresAt: TimestampSchema,
});

export const ClaimHeartbeatRecordedEventSchema = eventSchema('claim.heartbeat_recorded', {
  phaseId: IdSchema,
  claimId: IdSchema,
  developerId: IdSchema,
  leaseExpiresAt: TimestampSchema,
});

export const PhaseStartedEventSchema = eventSchema('phase.started', {
  phaseId: IdSchema,
  developerId: IdSchema,
});

export const PhaseSubmittedEventSchema = eventSchema('phase.submitted', {
  phaseId: IdSchema,
  developerId: IdSchema,
  summary: boundedString(1, 2000),
  branch: boundedString(1, 120),
  prUrl: boundedString(1, 2048),
});

export const PhaseApprovedEventSchema = eventSchema('phase.approved', {
  phaseId: IdSchema,
  managerId: IdSchema,
  comment: boundedString(0, 500).optional(),
});

export const PhaseRejectedEventSchema = eventSchema('phase.rejected', {
  phaseId: IdSchema,
  managerId: IdSchema,
  reason: boundedString(1, 1000),
});

export const PhaseBlockedEventSchema = eventSchema('phase.blocked', {
  phaseId: IdSchema,
  actorId: IdSchema,
  reason: boundedString(1, 1000),
});

export const PhaseUnblockedEventSchema = eventSchema('phase.unblocked', {
  phaseId: IdSchema,
  actorId: IdSchema,
});

export const PhaseReleasedEventSchema = eventSchema('phase.released', {
  phaseId: IdSchema,
  claimId: IdSchema,
  developerId: IdSchema,
});

export const PhaseAbandonedEventSchema = eventSchema('phase.abandoned', {
  phaseId: IdSchema,
  claimId: IdSchema,
  developerId: IdSchema,
});

export const GiftSentEventSchema = eventSchema('gift.sent', {
  giftId: IdSchema,
  senderId: IdSchema,
  recipientId: IdSchema,
  kind: GiftKindSchema,
  sparkCost: PositiveIntSchema,
});

export const XpAwardedEventSchema = eventSchema('xp.awarded', {
  userId: IdSchema,
  amount: XpAmountSchema,
  reason: boundedString(1, 500),
  sourceId: IdSchema.optional(),
});

export const SparksTransferredEventSchema = eventSchema('sparks.transferred', {
  fromUserId: IdSchema,
  toUserId: IdSchema,
  amount: SparkAmountSchema,
  reason: boundedString(1, 500),
});

export const DomainEventEnvelopeSchema = z.discriminatedUnion('type', [
  ProjectCreatedEventSchema,
  PhasePublishedEventSchema,
  PhaseClaimedEventSchema,
  ClaimHeartbeatRecordedEventSchema,
  PhaseStartedEventSchema,
  PhaseSubmittedEventSchema,
  PhaseApprovedEventSchema,
  PhaseRejectedEventSchema,
  PhaseBlockedEventSchema,
  PhaseUnblockedEventSchema,
  PhaseReleasedEventSchema,
  PhaseAbandonedEventSchema,
  GiftSentEventSchema,
  XpAwardedEventSchema,
  SparksTransferredEventSchema,
]);

export const DomainEventSchema = DomainEventEnvelopeSchema;

export type DomainEventEnvelope = z.infer<typeof DomainEventEnvelopeSchema>;

export type DomainEvent = DomainEventEnvelope;
