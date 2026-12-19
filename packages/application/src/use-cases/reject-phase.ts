import { createPhaseRejectedEvent, parsePhaseId, type DomainEvent, type Phase } from '@conductor/domain';

import type { Actor } from '../dto/actor';
import type { RejectPhaseCommand, RejectPhaseOutput } from '../dto/phase-commands';
import { ok, type Result } from '../result';
import type { ApplicationError } from '../errors';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClockPort } from '../ports/clock';
import type { EventBusPort } from '../ports/event-bus';
import type { IdPort } from '../ports/id';
import type { PhaseRepository } from '../ports/phase-repository';
import type { ProjectRepository } from '../ports/project-repository';
import type { UnitOfWorkPort } from '../ports/unit-of-work';
import { appendAudit } from './support/audit';
import { fromDomain } from './support/domain-result';
import { eventMeta, type Instant } from './support/event-meta';
import { executeWithEvents } from './support/execute-with-events';
import { currentInstant } from './support/instant';
import { requireManagerOwnsPhase } from './support/phase-access';
import { parseTextField } from './support/validation';
import { loadPhase, transitionPhase } from './support/workflow';

export interface RejectPhaseDeps {
  readonly projects: ProjectRepository;
  readonly phases: PhaseRepository;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

export class RejectPhase {
  constructor(private readonly deps: RejectPhaseDeps) {}

  async execute(command: RejectPhaseCommand): Promise<Result<RejectPhaseOutput, ApplicationError>> {
    const phaseId = fromDomain(parsePhaseId(command.phaseId));
    if (!phaseId.ok) return phaseId;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const reason = parseTextField(command.reason, 'reason', 1, 1000);
    if (!reason.ok) return reason;
    const phase = await loadPhase(this.deps.phases, phaseId.value);
    if (!phase.ok) return phase;
    const owner = await requireManagerOwnsPhase(this.deps.projects, command.actor, phase.value);
    if (!owner.ok) return owner;
    const nextPhase = transitionPhase(phase.value, 'Reject', instant.value.iso);
    if (!nextPhase.ok) return nextPhase;
    return this.persist(command.actor, nextPhase.value, reason.value, instant.value);
  }

  private async persist(
    actor: Actor,
    phase: Phase,
    reason: string,
    instant: Instant,
  ): Promise<Result<RejectPhaseOutput, ApplicationError>> {
    return executeWithEvents(this.deps, async (events) => {
      const saved = await this.deps.phases.update(phase);
      if (!saved.ok) return saved;
      const audited = await appendAudit(this.deps, {
        actorId: actor.id,
        action: 'phase.rejected',
        entityType: 'phase',
        entityId: saved.value.id,
        occurredAt: instant.iso,
        metadata: { projectId: saved.value.projectId, reason },
      });
      if (!audited.ok) return audited;
      this.emit(events, saved.value.id, actor.id, reason, instant.iso);
      return ok({ phase: saved.value });
    });
  }

  private emit(
    events: DomainEvent[],
    phaseId: Phase['id'],
    managerId: Actor['id'],
    reason: string,
    nowIso: string,
  ): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(createPhaseRejectedEvent(meta, { phaseId, managerId, reason }));
  }
}
