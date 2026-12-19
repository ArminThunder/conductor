import type { GiftKind } from '../entities/gift';
import type { GiftId, UserId } from '../value-objects/ids';
import type { SparkAmount } from '../value-objects/sparks';
import type { XpAmount } from '../value-objects/xp';
import { createDomainEvent, type DomainEventEnvelope, type EventMeta } from './envelope';

export interface GiftSentPayload {
  readonly giftId: GiftId;
  readonly senderId: UserId;
  readonly recipientId: UserId;
  readonly kind: GiftKind;
  readonly sparkCost: SparkAmount;
}

export type GiftSentEvent = DomainEventEnvelope<'gift.sent', GiftSentPayload>;

export function createGiftSentEvent(meta: EventMeta, payload: GiftSentPayload): GiftSentEvent {
  return createDomainEvent('gift.sent', meta, payload);
}

export interface XpAwardedPayload {
  readonly userId: UserId;
  readonly amount: XpAmount;
  readonly reason: string;
  readonly sourceId?: string;
}

export type XpAwardedEvent = DomainEventEnvelope<'xp.awarded', XpAwardedPayload>;

export function createXpAwardedEvent(meta: EventMeta, payload: XpAwardedPayload): XpAwardedEvent {
  const core = { userId: payload.userId, amount: payload.amount, reason: payload.reason };
  const frozenPayload = payload.sourceId === undefined ? core : { ...core, sourceId: payload.sourceId };
  return createDomainEvent('xp.awarded', meta, frozenPayload);
}

export interface SparksTransferredPayload {
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: SparkAmount;
  readonly reason: string;
}

export type SparksTransferredEvent = DomainEventEnvelope<'sparks.transferred', SparksTransferredPayload>;

export function createSparksTransferredEvent(
  meta: EventMeta,
  payload: SparksTransferredPayload,
): SparksTransferredEvent {
  return createDomainEvent('sparks.transferred', meta, payload);
}
