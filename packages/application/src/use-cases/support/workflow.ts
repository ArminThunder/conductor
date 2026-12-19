import {
  parsePositiveSafeInt,
  PhaseStateMachine,
  withPhaseStatus,
  type Claim,
  type Phase,
  type PhaseCommand,
  type PhaseId,
  type Project,
  type ProjectId,
} from '@conductor/domain';

import { forbidden, leaseExpired, notFound, toApplicationError, type ApplicationError } from '../../errors';
import { err, ok, type Result } from '../../result';
import type { Actor } from '../../dto/actor';
import type { ClaimRepository } from '../../ports/claim-repository';
import type { PhaseRepository } from '../../ports/phase-repository';
import type { ProjectRepository } from '../../ports/project-repository';
import { fromDomain } from './domain-result';

const STATE_MACHINE = new PhaseStateMachine();

export async function loadPhase(
  phases: PhaseRepository,
  phaseId: PhaseId,
): Promise<Result<Phase, ApplicationError>> {
  const found = await phases.findById(phaseId);
  if (!found.ok) return found;
  if (found.value === null) return err(notFound('Phase', phaseId));
  return ok(found.value);
}

export async function loadProject(
  projects: ProjectRepository,
  projectId: ProjectId,
): Promise<Result<Project, ApplicationError>> {
  const found = await projects.findById(projectId);
  if (!found.ok) return found;
  if (found.value === null) return err(notFound('Project', projectId));
  return ok(found.value);
}

export function requireManagerOwnsProject(actor: Actor, project: Project): Result<void, ApplicationError> {
  if (actor.role !== 'manager') {
    return err(forbidden('Only managers can manage projects'));
  }
  if (project.managerId !== actor.id) {
    return err(forbidden('Only the project owner can manage this project'));
  }
  return ok(undefined);
}

export function requireDeveloper(actor: Actor, action: string): Result<void, ApplicationError> {
  if (actor.role !== 'developer') {
    return err(forbidden(`Only developers can ${action}`));
  }
  return ok(undefined);
}

export async function loadActiveClaim(
  claims: ClaimRepository,
  phaseId: PhaseId,
): Promise<Result<Claim, ApplicationError>> {
  const found = await claims.findActiveByPhaseId(phaseId);
  if (!found.ok) return found;
  if (found.value === null) {
    return err(leaseExpired(undefined, 'No active claim exists for this phase'));
  }
  return ok(found.value);
}

export function transitionPhase(
  phase: Phase,
  command: PhaseCommand,
  nowIso: string,
): Result<Phase, ApplicationError> {
  const transitioned = STATE_MACHINE.transition({ status: phase.status }, command);
  if (!transitioned.ok) return err(toApplicationError(transitioned.error));
  return fromDomain(withPhaseStatus(phase, transitioned.value.status, nowIso));
}

export function validateLeaseDuration(leaseDurationMs: number): Result<number, ApplicationError> {
  const parsed = parsePositiveSafeInt(leaseDurationMs, 'leaseDurationMs');
  return fromDomain(parsed);
}
