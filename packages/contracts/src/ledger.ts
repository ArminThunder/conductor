import { z } from 'zod';

import {
  boundedString,
  IdSchema,
  SignedSafeIntSchema,
  SparkAmountSchema,
  TimestampSchema,
  VersionSchema,
  XpAmountSchema,
} from './primitives';

export const XpLedgerEntrySchema = z
  .object({
    id: IdSchema,
    userId: IdSchema,
    projectId: IdSchema.optional(),
    phaseId: IdSchema.optional(),
    sourceRuleId: boundedString(1, 100),
    sourceRuleVersion: VersionSchema,
    deltaXp: SignedSafeIntSchema,
    balanceAfter: XpAmountSchema,
    reason: boundedString(1, 500),
    idempotencyKey: boundedString(1, 200),
    createdAt: TimestampSchema,
  })
  .strict();

export type XpLedgerEntry = z.infer<typeof XpLedgerEntrySchema>;

export const SparkLedgerEntrySchema = z
  .object({
    id: IdSchema,
    userId: IdSchema,
    projectId: IdSchema.optional(),
    phaseId: IdSchema.optional(),
    sourceRuleId: boundedString(1, 100),
    sourceRuleVersion: VersionSchema,
    deltaSparks: SignedSafeIntSchema,
    balanceAfter: SparkAmountSchema,
    reason: boundedString(1, 500),
    idempotencyKey: boundedString(1, 200),
    createdAt: TimestampSchema,
  })
  .strict();

export type SparkLedgerEntry = z.infer<typeof SparkLedgerEntrySchema>;
