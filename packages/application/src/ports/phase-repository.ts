import type { Phase, PhaseId, ProjectId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { MutableRepository } from './repository';

export interface PhaseRepository extends MutableRepository<Phase, PhaseId> {
  findByIds(ids: readonly PhaseId[]): Promise<Result<readonly Phase[], ApplicationError>>;
  listByProject(projectId: ProjectId): Promise<Result<readonly Phase[], ApplicationError>>;
}
