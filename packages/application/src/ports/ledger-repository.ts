import type { LedgerEntryId, SparkLedgerEntry, UserId, XpLedgerEntry } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { Page, PageRequest } from '../dto/pagination';

/** Append-only XP ledger: no updates or deletes are exposed. */
export interface XpLedgerRepository {
  append(entry: XpLedgerEntry): Promise<Result<XpLedgerEntry, ApplicationError>>;
  findById(id: LedgerEntryId): Promise<Result<XpLedgerEntry | null, ApplicationError>>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Result<XpLedgerEntry | null, ApplicationError>>;
  listByUser(userId: UserId, page?: PageRequest): Promise<Result<Page<XpLedgerEntry>, ApplicationError>>;
}

/** Append-only Sparks ledger: no updates or deletes are exposed. */
export interface SparkLedgerRepository {
  append(entry: SparkLedgerEntry): Promise<Result<SparkLedgerEntry, ApplicationError>>;
  findById(id: LedgerEntryId): Promise<Result<SparkLedgerEntry | null, ApplicationError>>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Result<SparkLedgerEntry | null, ApplicationError>>;
  listByUser(userId: UserId, page?: PageRequest): Promise<Result<Page<SparkLedgerEntry>, ApplicationError>>;
}
