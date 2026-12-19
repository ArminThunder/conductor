import {
  createPhaseAbandonedEvent,
  nextPhaseStatus,
  withClaimClosed,
  type Claim,
  type DomainEvent,
  type Phase,
} from '@conductor/domain';

import type { AbandonedClaim, AbandonStaleClaimOutput } from '../dto/phase-commands';
import { err, ok, type Result } from '../result';
import { toApplicationError, validationFailed, type ApplicationError } from '../errors';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClaimLease, ClaimLeasePort } from '../ports/claim-lease';
import type { ClaimRepository } from '../ports/claim-repository';
import type { ClockPort } from '../ports/clock';
import type { EventBusPort } from '../ports/event-bus';
import type { IdPort } from '../ports/id';
import type { PhaseRepository } from '../ports/phase-repository';
import type { UnitOfWorkPort } from '../ports/unit-of-work';
import { appendAudit } from './support/audit';
import { eventMeta, type Instant } from './support/event-meta';
import { executeWithEvents } from './support/execute-with-events';
import { currentInstant } from './support/instant';
import { transitionPhase } from './support/workflow';

export interface AbandonStaleClaimDeps {
  readonly phases: PhaseRepository;
  readonly claims: ClaimRepository;
  readonly lease: ClaimLeasePort;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

export class AbandonStaleClaim {
  constructor(private readonly deps: AbandonStaleClaimDeps) {}

  async execute(
    command: Readonly<Record<string, never>>,
  ): Promise<Result<AbandonStaleClaimOutput, ApplicationError>> {
    const unexpected = Object.keys(command)[0];
    if (unexpected !== undefined) {
      return err(validationFailed('Unexpected command property', unexpected));
    }
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const swept = await this.deps.lease.sweepExpired(instant.value.date);
    if (!swept.ok) return swept;
    const abandoned: AbandonedClaim[] = [];
    for (const lease of swept.value) {
      const outcome = await this.abandonLease(lease, instant.value);
      if (!outcome.ok) return outcome;
      if (outcome.value !== null) abandoned.push(outcome.value);
    }
    return ok({ abandoned });
  }

  private async abandonLease(
    lease: ClaimLease,
    instant: Instant,
  ): Promise<Result<AbandonedClaim | null, ApplicationError>> {
    const phase = await this.deps.phases.findById(lease.phaseId);
    if (!phase.ok) return phase;
    if (phase.value === null) return ok(null);
    if (nextPhaseStatus(phase.value.status, 'Abandon') === undefined) return ok(null);
    const nextPhase = transitionPhase(phase.value, 'Abandon', instant.iso);
    if (!nextPhase.ok) return nextPhase;
    const active = await this.deps.claims.findActiveByPhaseId(lease.phaseId);
    if (!active.ok) return active;
    if (active.value === null) return ok(null);
    const closed = withClaimClosed(active.value, 'expired', instant.iso);
    if (!closed.ok) return err(toApplicationError(closed.error));
    return this.commit(lease, nextPhase.value, closed.value, instant);
  }

  private async commit(
    lease: ClaimLease,
    phase: Phase,
    claim: Claim,
    instant: Instant,
  ): Promise<Result<AbandonedClaim, ApplicationError>> {
    return executeWithEvents(this.deps, (events) => this.apply(lease, phase, claim, instant, events));
  }

  private async apply(
    lease: ClaimLease,
    phase: Phase,
    claim: Claim,
    instant: Instant,
    events: DomainEvent[],
  ): Promise<Result<AbandonedClaim, ApplicationError>> {
    const savedClaim = await this.deps.claims.update(claim);
    if (!savedClaim.ok) return savedClaim;
    const savedPhase = await this.deps.phases.update(phase);
    if (!savedPhase.ok) return savedPhase;
    const audited = await this.audit(savedClaim.value, savedPhase.value, lease, instant.iso);
    if (!audited.ok) return audited;
    this.emit(events, savedPhase.value.id, savedClaim.value.id, lease, instant.iso);
    return ok({
      phaseId: savedPhase.value.id,
      claimId: savedClaim.value.id,
      developerId: lease.developerId,
      abandonedAt: instant.iso,
    });
  }

  private async audit(
    claim: Claim,
    phase: Phase,
    lease: ClaimLease,
    nowIso: string,
  ): Promise<Result<void, ApplicationError>> {
    return appendAudit(this.deps, {
      actorId: null,
      action: 'phase.abandoned',
      entityType: 'phase',
      entityId: phase.id,
      occurredAt: nowIso,
      metadata: { claimId: claim.id, developerId: lease.developerId },
    });
  }

  private emit(
    events: DomainEvent[],
    phaseId: Phase['id'],
    claimId: Claim['id'],
    lease: ClaimLease,
    nowIso: string,
  ): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(
      createPhaseAbandonedEvent(meta, {
        phaseId,
        claimId,
        developerId: lease.developerId,
      }),
    );
  }
}
