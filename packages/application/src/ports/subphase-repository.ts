import type { PhaseId, Subphase, SubphaseId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { MutableRepository } from './repository';

export interface SubphaseRepository extends MutableRepository<Subphase, SubphaseId> {
  listByPhase(phaseId: PhaseId): Promise<Result<readonly Subphase[], ApplicationError>>;
}
