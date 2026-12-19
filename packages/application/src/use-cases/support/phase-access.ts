import { validateClaimOwnership, type Claim, type Phase } from '@conductor/domain';

import type { Actor } from '../../dto/actor';
import { forbidden, toApplicationError, type ApplicationError } from '../../errors';
import type { ClaimRepository } from '../../ports/claim-repository';
import type { ProjectRepository } from '../../ports/project-repository';
import { err, ok, type Result } from '../../result';
import { loadActiveClaim, loadProject, requireManagerOwnsProject } from './workflow';

export async function requireManagerOwnsPhase(
  projects: ProjectRepository,
  actor: Actor,
  phase: Phase,
): Promise<Result<void, ApplicationError>> {
  if (actor.role !== 'manager') {
    return err(forbidden('Only managers can manage projects'));
  }
  const project = await loadProject(projects, phase.projectId);
  if (!project.ok) return project;
  return requireManagerOwnsProject(actor, project.value);
}

export async function requireClaimOwner(
  claims: ClaimRepository,
  phaseId: Phase['id'],
  actorId: Actor['id'],
  nowIso: string,
): Promise<Result<Claim, ApplicationError>> {
  const active = await loadActiveClaim(claims, phaseId);
  if (!active.ok) return active;
  const ownership = validateClaimOwnership(active.value, actorId, nowIso);
  if (!ownership.ok) return err(toApplicationError(ownership.error));
  return ok(ownership.value);
}

export interface ClaimAccessDeps {
  readonly projects: ProjectRepository;
  readonly claims: ClaimRepository;
}

export async function requireManagerOrClaimOwner(
  deps: ClaimAccessDeps,
  actor: Actor,
  phase: Phase,
  nowIso: string,
): Promise<Result<void, ApplicationError>> {
  if (actor.role === 'manager') {
    return requireManagerOwnsPhase(deps.projects, actor, phase);
  }
  const owned = await requireClaimOwner(deps.claims, phase.id, actor.id, nowIso);
  if (!owned.ok) return owned;
  return ok(undefined);
}
