import type { Phase, Project, ProjectId } from '@conductor/domain';

import type { Actor } from './actor';

export interface CreateProjectCommand {
  readonly actor: Actor;
  readonly title: string;
  readonly brief: string;
  readonly repoUrl: string;
  readonly visibility: string;
  readonly sparksBudget: number;
}

export interface CreateProjectOutput {
  readonly project: Project;
}

export interface PublishPhasesCommand {
  readonly actor: Actor;
  readonly projectId: string;
}

export interface PublishPhasesOutput {
  readonly projectId: ProjectId;
  readonly publishedPhases: readonly Phase[];
}
