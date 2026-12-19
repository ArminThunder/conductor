import { z } from 'zod';

import { NonNegativeIntSchema, PositiveIntSchema } from './primitives';

export const PageQuerySchema = z
  .object({
    limit: z.number().int().min(1).max(100).default(20),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

export type PageQuery = z.infer<typeof PageQuerySchema>;

export const PageMetaSchema = z
  .object({
    total: NonNegativeIntSchema,
    limit: PositiveIntSchema.max(100),
    offset: NonNegativeIntSchema,
  })
  .strict();

export type PageMeta = z.infer<typeof PageMetaSchema>;

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export function PageSchema<TSchema extends z.ZodType>(itemSchema: TSchema) {
  return z
    .object({
      items: z.array(itemSchema),
      total: NonNegativeIntSchema,
      limit: z.number().int().min(1).max(100),
      offset: NonNegativeIntSchema,
    })
    .strict();
}

export type PageOf<TSchema extends z.ZodType> = z.infer<ReturnType<typeof PageSchema<TSchema>>>;
