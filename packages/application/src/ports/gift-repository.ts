import type { Gift, GiftId, UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { Page, PageRequest } from '../dto/pagination';
import type { MutableRepository } from './repository';

export interface GiftRepository extends MutableRepository<Gift, GiftId> {
  listByRecipient(recipientId: UserId, page?: PageRequest): Promise<Result<Page<Gift>, ApplicationError>>;
  listBySender(senderId: UserId, page?: PageRequest): Promise<Result<Page<Gift>, ApplicationError>>;
}
