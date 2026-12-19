import {
  createClaimHeartbeatRecordedEvent,
  parsePhaseId,
  validateClaimOwnership,
  withClaimHeartbeat,
  type Claim,
  type DomainEvent,
  type Phase,
} from '@conductor/domain';

import type { Actor } from '../dto/actor';
import type { HeartbeatClaimCommand, HeartbeatClaimOutput } from '../dto/phase-commands';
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
import { resolveLeaseDuration } from './support/lease';
import { loadActiveClaim, loadPhase, requireDeveloper } from './support/workflow';

export interface HeartbeatClaimDeps {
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

export class HeartbeatClaim {
  constructor(private readonly deps: HeartbeatClaimDeps) {}

  async execute(command: HeartbeatClaimCommand): Promise<Result<HeartbeatClaimOutput, ApplicationError>> {
    const phaseId = fromDomain(parsePhaseId(command.phaseId));
    if (!phaseId.ok) return phaseId;
    const role = requireDeveloper(command.actor, 'heartbeat claims');
    if (!role.ok) return role;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const duration = resolveLeaseDuration(this.deps.leaseDurationMs);
    if (!duration.ok) return duration;
    const phase = await loadPhase(this.deps.phases, phaseId.value);
    if (!phase.ok) return phase;
    const active = await loadActiveClaim(this.deps.claims, phase.value.id);
    if (!active.ok) return active;
    const ownership = validateClaimOwnership(active.value, command.actor.id, instant.value.iso);
    if (!ownership.ok) return err(toApplicationError(ownership.error));
    return this.renew(command.actor, phase.value, ownership.value, duration.value, instant.value);
  }

  private async renew(
    actor: Actor,
    phase: Phase,
    claim: Claim,
    durationMs: number,
    instant: Instant,
  ): Promise<Result<HeartbeatClaimOutput, ApplicationError>> {
    return executeWithEvents(this.deps, async (events) => {
      const renewed = await this.deps.lease.renew(claim.id, actor.id, durationMs, instant.date);
      if (!renewed.ok) return renewed;
      return this.store(actor, phase, claim, renewed.value.expiresAt.toISOString(), instant, events);
    });
  }

  private async store(
    actor: Actor,
    phase: Phase,
    claim: Claim,
    leaseExpiresAt: string,
    instant: Instant,
    events: DomainEvent[],
  ): Promise<Result<HeartbeatClaimOutput, ApplicationError>> {
    const heartbeat = withClaimHeartbeat(claim, instant.iso, leaseExpiresAt);
    if (!heartbeat.ok) return err(toApplicationError(heartbeat.error));
    const saved = await this.deps.claims.update(heartbeat.value);
    if (!saved.ok) return saved;
    const audited = await appendAudit(this.deps, {
      actorId: actor.id,
      action: 'claim.heartbeat_recorded',
      entityType: 'claim',
      entityId: saved.value.id,
      occurredAt: instant.iso,
      metadata: { phaseId: phase.id, leaseExpiresAt },
    });
    if (!audited.ok) return audited;
    this.emit(events, phase.id, saved.value, actor.id, leaseExpiresAt, instant.iso);
    return ok({ phase, claim: saved.value, leaseExpiresAt });
  }

  private emit(
    events: DomainEvent[],
    phaseId: Phase['id'],
    claim: Claim,
    developerId: Actor['id'],
    leaseExpiresAt: string,
    nowIso: string,
  ): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(
      createClaimHeartbeatRecordedEvent(meta, {
        phaseId,
        claimId: claim.id,
        developerId,
        leaseExpiresAt,
      }),
    );
  }
}
