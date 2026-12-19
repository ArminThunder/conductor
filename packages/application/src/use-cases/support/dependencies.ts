import { createDependencyGraphFromPhases, type Phase, type PhaseId } from '@conductor/domain';

import type { ApplicationError } from '../../errors';
import type { PhaseRepository } from '../../ports/phase-repository';
import { ok, type Result } from '../../result';
import { fromDomain } from './domain-result';

/**
 * Resolves the dependencies of a phase that are not yet `done` using the project's dependency
 * graph and current phase statuses. Unknown dependency edges surface as validation errors.
 */
export async function loadUnresolvedDependencies(
  phases: PhaseRepository,
  phase: Phase,
): Promise<Result<readonly PhaseId[], ApplicationError>> {
  const listed = await phases.listByProject(phase.projectId);
  if (!listed.ok) return listed;
  const graph = createDependencyGraphFromPhases(
    listed.value.map((item) => ({
      id: item.id,
      order: item.order,
      dependsOn: item.dependsOn,
    })),
  );
  if (!graph.ok) return fromDomain(graph);
  const statuses = new Map(listed.value.map((item) => [item.id, item.status] as const));
  const unresolved = graph.value.edges
    .filter((edge) => edge.dependent === phase.id && statuses.get(edge.dependency) !== 'done')
    .map((edge) => edge.dependency);
  return ok(unresolved);
}
