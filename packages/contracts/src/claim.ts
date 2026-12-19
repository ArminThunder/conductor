import { z } from 'zod';

import { IdSchema, TimestampSchema, VersionSchema } from './primitives';

export const CLAIM_STATUSES = ['active', 'released', 'expired', 'completed'] as const;

export const ClaimStatusSchema = z.enum(CLAIM_STATUSES);

export type ClaimStatus = z.infer<typeof ClaimStatusSchema>;

export const ClaimSchema = z
  .object({
    id: IdSchema,
    phaseId: IdSchema,
    developerId: IdSchema,
    claimedAt: TimestampSchema,
    leaseExpiresAt: TimestampSchema,
    lastHeartbeatAt: TimestampSchema.optional(),
    releasedAt: TimestampSchema.optional(),
    status: ClaimStatusSchema,
    version: VersionSchema,
  })
  .strict()
  .refine((claim) => Date.parse(claim.leaseExpiresAt) > Date.parse(claim.claimedAt), {
    error: 'leaseExpiresAt must be after claimedAt',
    path: ['leaseExpiresAt'],
  });

export type Claim = z.infer<typeof ClaimSchema>;
