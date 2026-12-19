import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import {
  parseGiftId,
  parseProjectId,
  parseUserId,
  type GiftId,
  type ProjectId,
  type UserId,
} from '../value-objects/ids';
import { parsePositiveSafeInt } from '../value-objects/numbers';
import { parseBoundedText } from '../value-objects/text';
import { parseTimestamp } from '../value-objects/timestamp';

export const GIFT_KINDS = ['cosmetic', 'xp_boost', 'coffee_break', 'spark_tip'] as const;

export type GiftKind = (typeof GIFT_KINDS)[number];

export interface Gift {
  readonly id: GiftId;
  readonly senderId: UserId;
  readonly recipientId: UserId;
  readonly projectId?: ProjectId;
  readonly kind: GiftKind;
  readonly message: string;
  readonly sparkCost: number;
  readonly opened: boolean;
  readonly openedAt?: string;
  readonly createdAt: string;
  readonly version: number;
}

export interface CreateGiftInput {
  readonly id: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly projectId?: string;
  readonly kind: string;
  readonly message?: string;
  readonly sparkCost: number;
  readonly opened?: boolean;
  readonly openedAt?: string;
  readonly now: string;
}

interface GiftParticipants {
  readonly id: GiftId;
  readonly senderId: UserId;
  readonly recipientId: UserId;
  readonly projectId?: ProjectId;
}

interface GiftCore {
  readonly kind: GiftKind;
  readonly message: string;
  readonly sparkCost: number;
}

interface GiftAudit {
  readonly opened: boolean;
  readonly openedAt?: string;
  readonly now: string;
}

function parseGiftKind(value: string): Result<GiftKind, ValidationError> {
  if ((GIFT_KINDS as readonly string[]).includes(value)) {
    return ok(value as GiftKind);
  }
  return err(validationError('kind', 'Expected a known gift kind'));
}

function parseGiftParticipants(input: CreateGiftInput): Result<GiftParticipants, ValidationError> {
  const id = parseGiftId(input.id);
  if (!id.ok) return err(id.error);
  const senderId = parseUserId(input.senderId);
  if (!senderId.ok) return err(senderId.error);
  const recipientId = parseUserId(input.recipientId);
  if (!recipientId.ok) return err(recipientId.error);
  if (senderId.value === recipientId.value) {
    return err(validationError('recipientId', 'A gift cannot be sent to oneself'));
  }
  if (input.projectId === undefined) {
    return ok({ id: id.value, senderId: senderId.value, recipientId: recipientId.value });
  }
  const projectId = parseProjectId(input.projectId);
  if (!projectId.ok) return err(projectId.error);
  return ok({
    id: id.value,
    senderId: senderId.value,
    recipientId: recipientId.value,
    projectId: projectId.value,
  });
}

function parseGiftCore(input: CreateGiftInput): Result<GiftCore, ValidationError> {
  const kind = parseGiftKind(input.kind);
  if (!kind.ok) return err(kind.error);
  const message = parseBoundedText(input.message ?? '', 'message', 0, 280);
  if (!message.ok) return err(message.error);
  const sparkCost = parsePositiveSafeInt(input.sparkCost, 'sparkCost');
  if (!sparkCost.ok) return err(sparkCost.error);
  return ok({ kind: kind.value, message: message.value, sparkCost: sparkCost.value });
}

function parseGiftAudit(input: CreateGiftInput): Result<GiftAudit, ValidationError> {
  const now = parseTimestamp(input.now, 'now');
  if (!now.ok) return err(now.error);
  const opened = input.opened ?? false;
  if (input.openedAt === undefined) return ok({ opened, now: now.value });
  const openedAt = parseTimestamp(input.openedAt, 'openedAt');
  if (!openedAt.ok) return err(openedAt.error);
  return ok({ opened, openedAt: openedAt.value, now: now.value });
}

export function createGift(input: CreateGiftInput): Result<Gift, ValidationError> {
  const participants = parseGiftParticipants(input);
  if (!participants.ok) return participants;
  const core = parseGiftCore(input);
  if (!core.ok) return core;
  const audit = parseGiftAudit(input);
  if (!audit.ok) return audit;
  return ok(
    Object.freeze({
      ...participants.value,
      ...core.value,
      opened: audit.value.opened,
      ...(audit.value.openedAt !== undefined ? { openedAt: audit.value.openedAt } : {}),
      createdAt: audit.value.now,
      version: 1,
    }),
  );
}
