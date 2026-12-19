import { z } from 'zod';

import { boundedString, IdSchema, TimestampSchema, VersionSchema } from './primitives';

export const ROLES = ['manager', 'developer'] as const;

export const RoleSchema = z.enum(ROLES);

export type Role = z.infer<typeof RoleSchema>;

export const UserSchema = z
  .object({
    id: IdSchema,
    email: z.email().max(254),
    displayName: boundedString(1, 100),
    role: RoleSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    version: VersionSchema,
  })
  .strict();

export type User = z.infer<typeof UserSchema>;
