import type { ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import {
  parseLedgerEntryId,
  parsePhaseId,
  parseProjectId,
  parseUserId,
  type LedgerEntryId,
  type PhaseId,
  type ProjectId,
  type UserId,
} from '../value-objects/ids';
import { parsePositiveSafeInt, parseSignedSafeInt } from '../value-objects/numbers';
import { parseSparkAmount, type SparkAmount } from '../value-objects/sparks';
import { parseBoundedText } from '../value-objects/text';
import { parseTimestamp } from '../value-objects/timestamp';
import { parseXpAmount, type XpAmount } from '../value-objects/xp';

interface LedgerEntryInput {
  readonly id: string;
  readonly userId: string;
  readonly projectId?: string;
  readonly phaseId?: string;
  readonly sourceRuleId: string;
  readonly sourceRuleVersion: number;
  readonly reason: string;
  readonly idempotencyKey: string;
  readonly createdAt: string;
}

export interface CreateXpLedgerEntryInput extends LedgerEntryInput {
  readonly deltaXp: number;
  readonly balanceAfter: number;
}

export interface CreateSparkLedgerEntryInput extends LedgerEntryInput {
  readonly deltaSparks: number;
  readonly balanceAfter: number;
}

export interface XpLedgerEntry {
  readonly id: LedgerEntryId;
  readonly userId: UserId;
  readonly projectId?: ProjectId;
  readonly phaseId?: PhaseId;
  readonly sourceRuleId: string;
  readonly sourceRuleVersion: number;
  readonly deltaXp: number;
  readonly balanceAfter: XpAmount;
  readonly reason: string;
  readonly idempotencyKey: string;
  readonly createdAt: string;
}

export interface SparkLedgerEntry {
  readonly id: LedgerEntryId;
  readonly userId: UserId;
  readonly projectId?: ProjectId;
  readonly phaseId?: PhaseId;
  readonly sourceRuleId: string;
  readonly sourceRuleVersion: number;
  readonly deltaSparks: number;
  readonly balanceAfter: SparkAmount;
  readonly reason: string;
  readonly idempotencyKey: string;
  readonly createdAt: string;
}

interface LedgerRefs {
  readonly projectId?: ProjectId;
  readonly phaseId?: PhaseId;
}

interface LedgerRule {
  readonly sourceRuleId: string;
  readonly sourceRuleVersion: number;
  readonly reason: string;
  readonly idempotencyKey: string;
  readonly createdAt: string;
}

interface LedgerBase extends LedgerRefs, LedgerRule {
  readonly id: LedgerEntryId;
  readonly userId: UserId;
}

function parseLedgerRefs(input: LedgerEntryInput): Result<LedgerRefs, ValidationError> {
  const projectId = input.projectId === undefined ? ok(undefined) : parseProjectId(input.projectId);
  if (!projectId.ok) return err(projectId.error);
  const phaseId = input.phaseId === undefined ? ok(undefined) : parsePhaseId(input.phaseId);
  if (!phaseId.ok) return err(phaseId.error);
  return ok({
    ...(projectId.value !== undefined ? { projectId: projectId.value } : {}),
    ...(phaseId.value !== undefined ? { phaseId: phaseId.value } : {}),
  });
}

function parseLedgerRule(input: LedgerEntryInput): Result<LedgerRule, ValidationError> {
  const sourceRuleId = parseBoundedText(input.sourceRuleId, 'sourceRuleId', 1, 100);
  if (!sourceRuleId.ok) return err(sourceRuleId.error);
  const sourceRuleVersion = parsePositiveSafeInt(input.sourceRuleVersion, 'sourceRuleVersion');
  if (!sourceRuleVersion.ok) return err(sourceRuleVersion.error);
  const reason = parseBoundedText(input.reason, 'reason', 1, 500);
  if (!reason.ok) return err(reason.error);
  const idempotencyKey = parseBoundedText(input.idempotencyKey, 'idempotencyKey', 1, 200);
  if (!idempotencyKey.ok) return err(idempotencyKey.error);
  const createdAt = parseTimestamp(input.createdAt, 'createdAt');
  if (!createdAt.ok) return err(createdAt.error);
  return ok({
    sourceRuleId: sourceRuleId.value,
    sourceRuleVersion: sourceRuleVersion.value,
    reason: reason.value,
    idempotencyKey: idempotencyKey.value,
    createdAt: createdAt.value,
  });
}

function parseLedgerBase(input: LedgerEntryInput): Result<LedgerBase, ValidationError> {
  const id = parseLedgerEntryId(input.id);
  if (!id.ok) return err(id.error);
  const userId = parseUserId(input.userId);
  if (!userId.ok) return err(userId.error);
  const refs = parseLedgerRefs(input);
  if (!refs.ok) return refs;
  const rule = parseLedgerRule(input);
  if (!rule.ok) return rule;
  return ok({ id: id.value, userId: userId.value, ...refs.value, ...rule.value });
}

export function createXpLedgerEntry(input: CreateXpLedgerEntryInput): Result<XpLedgerEntry, ValidationError> {
  const base = parseLedgerBase(input);
  if (!base.ok) return base;
  const deltaXp = parseSignedSafeInt(input.deltaXp, 'deltaXp');
  if (!deltaXp.ok) return err(deltaXp.error);
  const balanceAfter = parseXpAmount(input.balanceAfter, 'balanceAfter');
  if (!balanceAfter.ok) return err(balanceAfter.error);
  return ok(
    Object.freeze({
      ...base.value,
      deltaXp: deltaXp.value,
      balanceAfter: balanceAfter.value,
    }),
  );
}

export function createSparkLedgerEntry(
  input: CreateSparkLedgerEntryInput,
): Result<SparkLedgerEntry, ValidationError> {
  const base = parseLedgerBase(input);
  if (!base.ok) return base;
  const deltaSparks = parseSignedSafeInt(input.deltaSparks, 'deltaSparks');
  if (!deltaSparks.ok) return err(deltaSparks.error);
  const balanceAfter = parseSparkAmount(input.balanceAfter, 'balanceAfter');
  if (!balanceAfter.ok) return err(balanceAfter.error);
  return ok(
    Object.freeze({
      ...base.value,
      deltaSparks: deltaSparks.value,
      balanceAfter: balanceAfter.value,
    }),
  );
}
