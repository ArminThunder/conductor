import {
  createClaim,
  createPhaseClaimedEvent,
  parsePhaseId,
  validateClaim,
  type Claim,
  type ClaimContext,
  type ClaimId,
  type DomainEvent,
  type Phase,
} from '@conductor/domain';

import type { Actor } from '../dto/actor';
import type { ClaimPhaseCommand, ClaimPhaseOutput } from '../dto/phase-commands';
import { err, ok, type Result } from '../result';
import { toApplicationError, type ApplicationError } from '../errors';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClaimLease, ClaimLeasePort } from '../ports/claim-lease';
import type { ClaimRepository } from '../ports/claim-repository';
import type { ClockPort } from '../ports/clock';
import type { EventBusPort } from '../ports/event-bus';
import type { IdPort } from '../ports/id';
import type { PhaseRepository } from '../ports/phase-repository';
import type { UnitOfWorkPort } from '../ports/unit-of-work';
import { appendAudit } from './support/audit';
import { loadUnresolvedDependencies } from './support/dependencies';
import { fromDomain } from './support/domain-result';
import { eventMeta, type Instant } from './support/event-meta';
import { executeWithEvents } from './support/execute-with-events';
import { currentInstant } from './support/instant';
import { resolveLeaseDuration } from './support/lease';
import { loadPhase, requireDeveloper, transitionPhase } from './support/workflow';

export interface ClaimPhaseDeps {
  readonly phases: PhaseRepository;
  readonly claims: ClaimRepository;
  readonly lease: ClaimLeasePort;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
  readonly leaseDurationMs?: number;
}

interface ClaimContextInput {
  readonly actor: Actor;
  readonly unresolved: readonly Phase['id'][];
  readonly activeClaim: Claim | null;
}

function buildClaimContext(input: ClaimContextInput): ClaimContext {
  return {
    actorId: input.actor.id,
    actorRole: input.actor.role,
    unresolvedDependencies: input.unresolved,
    ...(input.activeClaim === null ? {} : { activeClaim: input.activeClaim }),
  };
}

export class ClaimPhase {
  constructor(private readonly deps: ClaimPhaseDeps) {}

  async execute(command: ClaimPhaseCommand): Promise<Result<ClaimPhaseOutput, ApplicationError>> {
    const phaseId = fromDomain(parsePhaseId(command.phaseId));
    if (!phaseId.ok) return phaseId;
    const role = requireDeveloper(command.actor, 'claim phases');
    if (!role.ok) return role;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const duration = resolveLeaseDuration(this.deps.leaseDurationMs);
    if (!duration.ok) return duration;
    const phase = await loadPhase(this.deps.phases, phaseId.value);
    if (!phase.ok) return phase;
    const context = await this.loadClaimContext(command.actor, phase.value);
    if (!context.ok) return context;
    const authorized = validateClaim(phase.value, context.value, instant.value.iso, duration.value);
    if (!authorized.ok) return err(toApplicationError(authorized.error));
    return this.commit(command, phase.value, duration.value, instant.value);
  }

  private async loadClaimContext(
    actor: Actor,
    phase: Phase,
  ): Promise<Result<ClaimContext, ApplicationError>> {
    const unresolved = await loadUnresolvedDependencies(this.deps.phases, phase);
    if (!unresolved.ok) return unresolved;
    const active = await this.deps.claims.findActiveByPhaseId(phase.id);
    if (!active.ok) return active;
    return ok(buildClaimContext({ actor, unresolved: unresolved.value, activeClaim: active.value }));
  }

  private async commit(
    command: ClaimPhaseCommand,
    phase: Phase,
    durationMs: number,
    instant: Instant,
  ): Promise<Result<ClaimPhaseOutput, ApplicationError>> {
    return executeWithEvents(this.deps, async (events) => {
      const acquired = await this.deps.lease.acquire(phase.id, command.actor.id, durationMs, instant.date);
      if (!acquired.ok) return acquired;
      const persisted = await this.persistClaim(command.actor, phase, acquired.value, instant, events);
      if (!persisted.ok) {
        await this.deps.lease.release(acquired.value.claimId, command.actor.id, instant.date);
      }
      return persisted;
    });
  }

  private async persistClaim(
    actor: Actor,
    phase: Phase,
    lease: ClaimLease,
    instant: Instant,
    events: DomainEvent[],
  ): Promise<Result<ClaimPhaseOutput, ApplicationError>> {
    const leaseExpiresAt = lease.expiresAt.toISOString();
    const claim = createClaim({
      id: lease.claimId,
      phaseId: phase.id,
      developerId: actor.id,
      claimedAt: instant.iso,
      leaseExpiresAt,
    });
    if (!claim.ok) return err(toApplicationError(claim.error));
    const nextPhase = transitionPhase(phase, 'Claim', instant.iso);
    if (!nextPhase.ok) return nextPhase;
    return this.storeClaim(actor, claim.value, nextPhase.value, leaseExpiresAt, instant, events);
  }

  private async storeClaim(
    actor: Actor,
    claim: Claim,
    nextPhase: Phase,
    leaseExpiresAt: string,
    instant: Instant,
    events: DomainEvent[],
  ): Promise<Result<ClaimPhaseOutput, ApplicationError>> {
    const savedClaim = await this.deps.claims.create(claim);
    if (!savedClaim.ok) return savedClaim;
    const savedPhase = await this.deps.phases.update(nextPhase);
    if (!savedPhase.ok) return savedPhase;
    const audited = await appendAudit(this.deps, {
      actorId: actor.id,
      action: 'phase.claimed',
      entityType: 'phase',
      entityId: savedPhase.value.id,
      occurredAt: instant.iso,
      metadata: { claimId: savedClaim.value.id, developerId: actor.id, leaseExpiresAt },
    });
    if (!audited.ok) return audited;
    this.emitClaimed(events, savedPhase.value.id, savedClaim.value.id, actor.id, leaseExpiresAt, instant.iso);
    return ok({ phase: savedPhase.value, claim: savedClaim.value, leaseExpiresAt });
  }

  private emitClaimed(
    events: DomainEvent[],
    phaseId: Phase['id'],
    claimId: ClaimId,
    developerId: Actor['id'],
    leaseExpiresAt: string,
    nowIso: string,
  ): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(createPhaseClaimedEvent(meta, { phaseId, claimId, developerId, leaseExpiresAt }));
  }
}
