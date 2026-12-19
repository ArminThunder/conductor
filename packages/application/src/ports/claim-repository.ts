import type { Claim, ClaimId, PhaseId, UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { Page, PageRequest } from '../dto/pagination';
import type { MutableRepository } from './repository';

export interface ClaimRepository extends MutableRepository<Claim, ClaimId> {
  findActiveByPhaseId(phaseId: PhaseId): Promise<Result<Claim | null, ApplicationError>>;
  listByDeveloper(developerId: UserId, page?: PageRequest): Promise<Result<Page<Claim>, ApplicationError>>;
}
