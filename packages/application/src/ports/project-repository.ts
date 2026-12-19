import type { Project, ProjectId } from '@conductor/domain';

import type { MutableRepository } from './repository';

export type ProjectRepository = MutableRepository<Project, ProjectId>;
