import { z } from 'zod';

import { boundedString, IdSchema, NonNegativeIntSchema, TimestampSchema, VersionSchema } from './primitives';

export const PHASE_STATUSES = [
  'draft',
  'published',
  'claimed',
  'in_progress',
  'in_review',
  'done',
  'blocked',
  'abandoned',
] as const;

export const PhaseStatusSchema = z.enum(PHASE_STATUSES);

export type PhaseStatus = z.infer<typeof PhaseStatusSchema>;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const uniqueIds = (ids: readonly string[]): boolean => new Set(ids).size === ids.length;

export const PhaseSchema = z
  .object({
    id: IdSchema,
    projectId: IdSchema,
    title: boundedString(1, 160),
    goal: boundedString(1, 4000),
    slug: z.string().min(1).max(80).regex(SLUG_PATTERN, 'Expected a lowercase slug'),
    status: PhaseStatusSchema,
    dependsOn: z.array(IdSchema).max(50).refine(uniqueIds, 'Dependencies must be unique'),
    acceptanceCriteria: z.array(boundedString(1, 500)).max(50),
    order: NonNegativeIntSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    version: VersionSchema,
  })
  .strict();

export type Phase = z.infer<typeof PhaseSchema>;
