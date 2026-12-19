import {
  createPhaseReleasedEvent,
  parsePhaseId,
  validateClaimOwnership,
  withClaimClosed,
  type Claim,
  type DomainEvent,
  type Phase,
} from '@conductor/domain';

import type { Actor } from '../dto/actor';
import type { ReleaseClaimCommand, ReleaseClaimOutput } from '../dto/phase-commands';
import { err, ok, type Result } from '../result';
import { toApplicationError, type ApplicationError } from '../errors';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClaimLeasePort } from '../ports/claim-lease';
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

export interface ReleaseClaimDeps {
  readonly phases: PhaseRepository;
  readonly claims: ClaimRepository;
  readonly lease: ClaimLeasePort;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

export class ReleaseClaim {
  constructor(private readonly deps: ReleaseClaimDeps) {}

  async execute(command: ReleaseClaimCommand): Promise<Result<ReleaseClaimOutput, ApplicationError>> {
    const phaseId = fromDomain(parsePhaseId(command.phaseId));
    if (!phaseId.ok) return phaseId;
    const role = requireDeveloper(command.actor, 'release claims');
    if (!role.ok) return role;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const phase = await loadPhase(this.deps.phases, phaseId.value);
    if (!phase.ok) return phase;
    const active = await loadActiveClaim(this.deps.claims, phase.value.id);
    if (!active.ok) return active;
    const ownership = validateClaimOwnership(active.value, command.actor.id, instant.value.iso);
    if (!ownership.ok) return err(toApplicationError(ownership.error));
    return this.persist(command.actor, phase.value, ownership.value, instant.value);
  }

  private async persist(
    actor: Actor,
    phase: Phase,
    claim: Claim,
    instant: Instant,
  ): Promise<Result<ReleaseClaimOutput, ApplicationError>> {
    const nextPhase = transitionPhase(phase, 'Release', instant.iso);
    if (!nextPhase.ok) return nextPhase;
    const closed = withClaimClosed(claim, 'released', instant.iso);
    if (!closed.ok) return err(toApplicationError(closed.error));
    return executeWithEvents(this.deps, (events) =>
      this.commit(actor, nextPhase.value, closed.value, instant, events),
    );
  }

  private async commit(
    actor: Actor,
    phase: Phase,
    claim: Claim,
    instant: Instant,
    events: DomainEvent[],
  ): Promise<Result<ReleaseClaimOutput, ApplicationError>> {
    const savedClaim = await this.deps.claims.update(claim);
    if (!savedClaim.ok) return savedClaim;
    const savedPhase = await this.deps.phases.update(phase);
    if (!savedPhase.ok) return savedPhase;
    const audited = await appendAudit(this.deps, {
      actorId: actor.id,
      action: 'phase.released',
      entityType: 'phase',
      entityId: savedPhase.value.id,
      occurredAt: instant.iso,
      metadata: { claimId: savedClaim.value.id, developerId: actor.id },
    });
    if (!audited.ok) return audited;
    this.emit(events, savedPhase.value.id, savedClaim.value.id, actor.id, instant.iso);
    const released = await this.deps.lease.release(savedClaim.value.id, actor.id, instant.date);
    if (!released.ok) return released;
    return ok({ phase: savedPhase.value, claim: savedClaim.value });
  }

  private emit(
    events: DomainEvent[],
    phaseId: Phase['id'],
    claimId: Claim['id'],
    developerId: Actor['id'],
    nowIso: string,
  ): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(createPhaseReleasedEvent(meta, { phaseId, claimId, developerId }));
  }
}
