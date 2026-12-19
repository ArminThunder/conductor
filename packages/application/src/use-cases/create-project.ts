import {
  createProject,
  createProjectCreatedEvent,
  type DomainEvent,
  type Project,
  type UserId,
} from '@conductor/domain';

import { toApplicationError, type ApplicationError } from '../errors';
import { err, ok, type Result } from '../result';
import type { CreateProjectCommand, CreateProjectOutput } from '../dto/project-commands';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClockPort } from '../ports/clock';
import type { EventBusPort } from '../ports/event-bus';
import type { IdPort } from '../ports/id';
import type { ProjectRepository } from '../ports/project-repository';
import type { UnitOfWorkPort } from '../ports/unit-of-work';
import { appendAudit } from './support/audit';
import { eventMeta } from './support/event-meta';
import { executeWithEvents } from './support/execute-with-events';
import { currentInstant, requireRole } from './support/instant';

export interface CreateProjectDeps {
  readonly projects: ProjectRepository;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

export class CreateProject {
  constructor(private readonly deps: CreateProjectDeps) {}

  async execute(command: CreateProjectCommand): Promise<Result<CreateProjectOutput, ApplicationError>> {
    const allowed = requireRole(command.actor, 'manager', 'Only managers can create projects');
    if (!allowed.ok) return allowed;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const built = createProject({
      id: this.deps.ids.newId(),
      managerId: command.actor.id,
      title: command.title,
      brief: command.brief,
      repoUrl: command.repoUrl,
      visibility: command.visibility,
      sparksBudget: command.sparksBudget,
      now: instant.value.iso,
    });
    if (!built.ok) return err(toApplicationError(built.error));
    return executeWithEvents(this.deps, (events) =>
      this.persist(command, built.value, instant.value.iso, events),
    );
  }

  private async persist(
    command: CreateProjectCommand,
    builtProject: Project,
    nowIso: string,
    events: DomainEvent[],
  ): Promise<Result<CreateProjectOutput, ApplicationError>> {
    const created = await this.deps.projects.create(builtProject);
    if (!created.ok) return created;
    const audited = await appendAudit(this.deps, {
      actorId: command.actor.id,
      action: 'project.created',
      entityType: 'project',
      entityId: created.value.id,
      occurredAt: nowIso,
      metadata: { visibility: created.value.visibility },
    });
    if (!audited.ok) return audited;
    this.emit(events, command.actor.id, created.value, nowIso);
    return ok({ project: created.value });
  }

  private emit(events: DomainEvent[], managerId: UserId, project: Project, nowIso: string): void {
    const meta = eventMeta(this.deps.ids, project.id, nowIso);
    events.push(
      createProjectCreatedEvent(meta, {
        managerId,
        title: project.title,
        visibility: project.visibility,
      }),
    );
  }
}
