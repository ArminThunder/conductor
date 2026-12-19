import {
  createDependencyGraphFromPhases,
  createPhasePublishedEvent,
  detectCycles,
  parseProjectId,
  type Phase,
  type Project,
  type ProjectId,
} from '@conductor/domain';

import { invalidTransition, toApplicationError, validationFailed, type ApplicationError } from '../errors';
import { err, ok, type Result } from '../result';
import type { PublishPhasesCommand, PublishPhasesOutput } from '../dto/project-commands';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClockPort } from '../ports/clock';
import type { EventBusPort } from '../ports/event-bus';
import type { IdPort } from '../ports/id';
import type { PhaseRepository } from '../ports/phase-repository';
import type { ProjectRepository } from '../ports/project-repository';
import type { UnitOfWorkPort } from '../ports/unit-of-work';
import { appendAudit } from './support/audit';
import { eventMeta } from './support/event-meta';
import { executeWithEvents } from './support/execute-with-events';
import { currentInstant } from './support/instant';
import { loadProject, requireManagerOwnsProject, transitionPhase } from './support/workflow';

const MAX_PHASES_PER_PUBLISH = 200;

export interface PublishPhasesDeps {
  readonly projects: ProjectRepository;
  readonly phases: PhaseRepository;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

function validateGraph(phases: readonly Phase[]): Result<void, ApplicationError> {
  const graph = createDependencyGraphFromPhases(
    phases.map((phase) => ({
      id: phase.id,
      order: phase.order,
      dependsOn: phase.dependsOn,
    })),
  );
  if (!graph.ok) return err(toApplicationError(graph.error));
  const cycles = detectCycles(graph.value);
  if (!cycles.ok) return err(toApplicationError(cycles.error));
  return ok(undefined);
}

function validatePhaseList(phases: readonly Phase[]): Result<void, ApplicationError> {
  if (phases.length === 0) {
    return err(validationFailed('Project must have at least one phase before publishing', 'phases'));
  }
  if (phases.length > MAX_PHASES_PER_PUBLISH) {
    return err(validationFailed('Too many phases to publish at once', 'phases'));
  }
  for (const phase of phases) {
    if (phase.status !== 'draft') {
      return err(
        invalidTransition(`Cannot Publish a phase in ${phase.status} state`, phase.status, 'Publish'),
      );
    }
    if (phase.acceptanceCriteria.length === 0) {
      return err(
        validationFailed(
          `Phase ${phase.id} must define at least one acceptance criterion`,
          'acceptanceCriteria',
        ),
      );
    }
  }
  return validateGraph(phases);
}

function buildPublishedPhases(
  phases: readonly Phase[],
  nowIso: string,
): Result<readonly Phase[], ApplicationError> {
  const published: Phase[] = [];
  for (const phase of phases) {
    const next = transitionPhase(phase, 'Publish', nowIso);
    if (!next.ok) return next;
    published.push(next.value);
  }
  return ok(published);
}

export class PublishPhases {
  constructor(private readonly deps: PublishPhasesDeps) {}

  async execute(command: PublishPhasesCommand): Promise<Result<PublishPhasesOutput, ApplicationError>> {
    const projectId = parseProjectId(command.projectId);
    if (!projectId.ok) return err(toApplicationError(projectId.error));
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const project = await loadProject(this.deps.projects, projectId.value);
    if (!project.ok) return project;
    const owner = requireManagerOwnsProject(command.actor, project.value);
    if (!owner.ok) return owner;
    const phases = await this.preparePhases(project.value.id, instant.value.iso);
    if (!phases.ok) return phases;
    return this.persist(command.actor.id, project.value, phases.value, instant.value.iso);
  }

  private async preparePhases(
    projectId: ProjectId,
    nowIso: string,
  ): Promise<Result<readonly Phase[], ApplicationError>> {
    const listed = await this.deps.phases.listByProject(projectId);
    if (!listed.ok) return listed;
    const validated = validatePhaseList(listed.value);
    if (!validated.ok) return validated;
    return buildPublishedPhases(listed.value, nowIso);
  }

  private async persist(
    actorId: Project['managerId'],
    project: Project,
    phases: readonly Phase[],
    nowIso: string,
  ): Promise<Result<PublishPhasesOutput, ApplicationError>> {
    return executeWithEvents(this.deps, async (events) => {
      const saved = await this.savePhases(actorId, project, phases, nowIso);
      if (!saved.ok) return saved;
      events.push(
        createPhasePublishedEvent(eventMeta(this.deps.ids, project.id, nowIso), {
          phaseIds: saved.value.map((phase) => phase.id),
        }),
      );
      return ok({ projectId: project.id, publishedPhases: saved.value });
    });
  }

  private async savePhases(
    actorId: Project['managerId'],
    project: Project,
    phases: readonly Phase[],
    nowIso: string,
  ): Promise<Result<Phase[], ApplicationError>> {
    const saved: Phase[] = [];
    for (const phase of phases) {
      const updated = await this.deps.phases.update(phase);
      if (!updated.ok) return updated;
      const audited = await appendAudit(this.deps, {
        actorId,
        action: 'phase.published',
        entityType: 'phase',
        entityId: updated.value.id,
        occurredAt: nowIso,
        metadata: { projectId: project.id },
      });
      if (!audited.ok) return audited;
      saved.push(updated.value);
    }
    return ok(saved);
  }
}
