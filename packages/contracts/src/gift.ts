import { z } from 'zod';

import { boundedString, IdSchema, PositiveIntSchema, TimestampSchema, VersionSchema } from './primitives';

export const GIFT_KINDS = ['cosmetic', 'xp_boost', 'coffee_break', 'spark_tip'] as const;

export const GiftKindSchema = z.enum(GIFT_KINDS);

export type GiftKind = z.infer<typeof GiftKindSchema>;

export const GiftSchema = z
  .object({
    id: IdSchema,
    senderId: IdSchema,
    recipientId: IdSchema,
    projectId: IdSchema.optional(),
    kind: GiftKindSchema,
    message: boundedString(0, 280),
    sparkCost: PositiveIntSchema,
    opened: z.boolean(),
    openedAt: TimestampSchema.optional(),
    createdAt: TimestampSchema,
    version: VersionSchema,
  })
  .strict()
  .refine((gift) => gift.senderId !== gift.recipientId, {
    error: 'A gift cannot be sent to oneself',
    path: ['recipientId'],
  });

export type Gift = z.infer<typeof GiftSchema>;
