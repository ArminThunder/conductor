import type { Result } from '../result';
import type { ApplicationError } from '../errors';

export type LlmTask =
  | 'classify'
  | 'title'
  | 'summarize'
  | 'tag'
  | 'subphase-expand'
  | 'issue-text'
  | 'phase-decompose'
  | 'plan-review'
  | 'merge-conflict'
  | 'conflict-resolution';

/** Logical model name (e.g. `lite`, `flash-3.5`, `hydrogen`); never a provider model ID. */
export type LogicalModelName = string;

export interface LlmMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

/** Framework-free cancellation handle (compatible with DOM/Node AbortSignal adapters). */
export interface CancellationSignal {
  readonly cancelled: boolean;
  onCancel(listener: () => void): () => void;
}

export interface LlmRequestMetadata {
  readonly userId?: string;
  readonly keyId?: string;
  readonly projectLabel?: string;
  readonly requestId?: string;
}

export interface LlmUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly latencyMs?: number;
}

export interface LlmStructuredRequest<T> {
  readonly task: LlmTask;
  readonly messages: readonly LlmMessage[];
  readonly responseSchemaName: string;
  readonly logicalModelPreference?: readonly LogicalModelName[];
  readonly timeoutMs?: number;
  readonly signal?: CancellationSignal;
  readonly metadata?: LlmRequestMetadata;
  readonly parse: (value: unknown) => Result<T, ApplicationError>;
}

export interface LlmResponse<T> {
  readonly data: T;
  readonly rawText?: string;
  readonly usage: LlmUsage;
  readonly logicalModel: LogicalModelName;
  readonly providerModelId: string;
}

/**
 * Provider-neutral structured generation port. Validation is injected by the caller so the
 * application layer never imports Zod or any provider SDK.
 */
export interface LlmPort {
  generateStructured<T>(request: LlmStructuredRequest<T>): Promise<Result<LlmResponse<T>, ApplicationError>>;
}
