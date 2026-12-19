import {
  createPhaseStartedEvent,
  parsePhaseId,
  validateClaimOwnership,
  type DomainEvent,
  type Phase,
} from '@conductor/domain';

import type { Actor } from '../dto/actor';
import type { StartPhaseCommand, StartPhaseOutput } from '../dto/phase-commands';
import { err, ok, type Result } from '../result';
import { toApplicationError, type ApplicationError } from '../errors';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClaimRepository } from '../ports/claim-repository';
import type { ClockPort } from '../ports/clock';
import type { EventBusPort } from '../ports/event-bus';
import type { IdPort } from '../ports/id';
import type { PhaseRepository } from '../ports/phase-repository';
import type { UnitOfWorkPort } from '../ports/unit-of-work';
import { appendAudit } from './support/audit';
import { fromDomain } from './support/domain-result';
import { eventMeta, type Instant } from './support/event-meta';
import { executeWithEvents } from './support/execute-with-events';
import { currentInstant } from './support/instant';
import { loadActiveClaim, loadPhase, requireDeveloper, transitionPhase } from './support/workflow';

export interface StartPhaseDeps {
  readonly phases: PhaseRepository;
  readonly claims: ClaimRepository;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

export class StartPhase {
  constructor(private readonly deps: StartPhaseDeps) {}

  async execute(command: StartPhaseCommand): Promise<Result<StartPhaseOutput, ApplicationError>> {
    const phaseId = fromDomain(parsePhaseId(command.phaseId));
    if (!phaseId.ok) return phaseId;
    const role = requireDeveloper(command.actor, 'start phases');
    if (!role.ok) return role;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const phase = await loadPhase(this.deps.phases, phaseId.value);
    if (!phase.ok) return phase;
    const active = await loadActiveClaim(this.deps.claims, phase.value.id);
    if (!active.ok) return active;
    const ownership = validateClaimOwnership(active.value, command.actor.id, instant.value.iso);
    if (!ownership.ok) return err(toApplicationError(ownership.error));
    const nextPhase = transitionPhase(phase.value, 'Start', instant.value.iso);
    if (!nextPhase.ok) return nextPhase;
    return this.persist(command.actor, nextPhase.value, instant.value);
  }

  private async persist(
    actor: Actor,
    phase: Phase,
    instant: Instant,
  ): Promise<Result<StartPhaseOutput, ApplicationError>> {
    return executeWithEvents(this.deps, async (events) => {
      const saved = await this.deps.phases.update(phase);
      if (!saved.ok) return saved;
      const audited = await appendAudit(this.deps, {
        actorId: actor.id,
        action: 'phase.started',
        entityType: 'phase',
        entityId: saved.value.id,
        occurredAt: instant.iso,
        metadata: { developerId: actor.id },
      });
      if (!audited.ok) return audited;
      this.emit(events, saved.value.id, actor.id, instant.iso);
      return ok({ phase: saved.value });
    });
  }

  private emit(events: DomainEvent[], phaseId: Phase['id'], developerId: Actor['id'], nowIso: string): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(createPhaseStartedEvent(meta, { phaseId, developerId }));
  }
}
