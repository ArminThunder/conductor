import type { UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { Page, PageRequest } from '../dto/pagination';

export type AuditMetadataValue = string | number | boolean | null;

export interface AuditLogEntry {
  readonly id: string;
  readonly actorId: UserId | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly occurredAt: string;
  readonly metadata: Readonly<Record<string, AuditMetadataValue>>;
}

export interface AuditLogQuery {
  readonly actorId?: UserId;
  readonly action?: string;
  readonly entityType?: string;
  readonly entityId?: string;
  readonly page?: PageRequest;
}

/** Append-only audit log. Entries are written inside the same unit of work as the mutation. */
export interface AuditLogRepository {
  append(entry: AuditLogEntry): Promise<Result<AuditLogEntry, ApplicationError>>;
  list(query?: AuditLogQuery): Promise<Result<Page<AuditLogEntry>, ApplicationError>>;
}
