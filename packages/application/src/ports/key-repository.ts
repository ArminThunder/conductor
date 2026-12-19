import type { UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { Page, PageRequest } from '../dto/pagination';

export const KEY_STATUSES = ['active', 'cooldown', 'quarantined', 'disabled'] as const;

export type KeyStatus = (typeof KEY_STATUSES)[number];

export interface EncryptedKeyEnvelope {
  readonly version: number;
  readonly iv: string;
  readonly ciphertext: string;
  readonly authTag: string;
}

/** Persisted key-pool metadata; plaintext keys never cross this port. */
export interface StoredKey {
  readonly id: string;
  readonly userId: UserId;
  readonly label: string;
  readonly projectLabel?: string;
  readonly encryptedKey: EncryptedKeyEnvelope;
  readonly maskedTail: string;
  readonly status: KeyStatus;
  readonly createdAt: string;
  readonly lastUsedAt?: string;
  readonly lastValidatedAt?: string;
  readonly version: number;
}

export interface KeyRepository {
  create(key: StoredKey): Promise<Result<StoredKey, ApplicationError>>;
  findById(id: string): Promise<Result<StoredKey | null, ApplicationError>>;
  update(key: StoredKey): Promise<Result<StoredKey, ApplicationError>>;
  delete(id: string): Promise<Result<void, ApplicationError>>;
  listByUser(userId: UserId, page?: PageRequest): Promise<Result<Page<StoredKey>, ApplicationError>>;
}
