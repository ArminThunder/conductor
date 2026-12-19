import { z } from 'zod';

import { boundedString, IdSchema, SparkAmountSchema, TimestampSchema, VersionSchema } from './primitives';

export const PROJECT_VISIBILITY = ['public', 'invite_only', 'private'] as const;

export const ProjectVisibilitySchema = z.enum(PROJECT_VISIBILITY);

export type ProjectVisibility = z.infer<typeof ProjectVisibilitySchema>;

export const ProjectSchema = z
  .object({
    id: IdSchema,
    managerId: IdSchema,
    title: boundedString(1, 120),
    brief: boundedString(1, 5000),
    repoUrl: boundedString(1, 2048),
    visibility: ProjectVisibilitySchema,
    sparksBudget: SparkAmountSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    version: VersionSchema,
  })
  .strict();

export type Project = z.infer<typeof ProjectSchema>;
