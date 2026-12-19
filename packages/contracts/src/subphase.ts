import { z } from 'zod';

import { boundedString, IdSchema, NonNegativeIntSchema, TimestampSchema, VersionSchema } from './primitives';

export const SubphaseSchema = z
  .object({
    id: IdSchema,
    phaseId: IdSchema,
    title: boundedString(1, 160),
    description: boundedString(0, 2000),
    order: NonNegativeIntSchema,
    completed: z.boolean(),
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    version: VersionSchema,
  })
  .strict();

export type Subphase = z.infer<typeof SubphaseSchema>;
