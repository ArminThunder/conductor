import { z } from 'zod';

import { boundedString } from './primitives';

export const ERROR_CODES = [
  'validation_failed',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'claim_conflict',
  'lease_expired',
  'invalid_transition',
  'dependency_not_ready',
  'rate_limited',
  'quota_exhausted',
  'provider_unavailable',
  'internal_error',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorDetailSchema = z
  .object({
    path: boundedString(1, 200),
    message: boundedString(1, 500),
  })
  .strict();

export type ErrorDetail = z.infer<typeof ErrorDetailSchema>;

export const ApiErrorSchema = z
  .object({
    error: z
      .object({
        code: ErrorCodeSchema,
        message: boundedString(1, 500),
        details: z.array(ErrorDetailSchema).max(50).optional(),
        requestId: z.string().min(1).max(128),
      })
      .strict(),
  })
  .strict();

export type ApiError = z.infer<typeof ApiErrorSchema>;

export type ApiErrorBody = ApiError['error'];
