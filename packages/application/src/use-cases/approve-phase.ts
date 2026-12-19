import {
  createPhaseApprovedEvent,
  parsePhaseId,
  withClaimClosed,
  type Claim,
  type DomainEvent,
  type Phase,
} from '@conductor/domain';

import type { Actor } from '../dto/actor';
import type { ApprovePhaseCommand, ApprovePhaseOutput } from '../dto/phase-commands';
import { err, ok, type Result } from '../result';
import { toApplicationError, type ApplicationError } from '../errors';
import type { AuditLogRepository } from '../ports/audit-log-repository';
import type { ClaimRepository } from '../ports/claim-repository';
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

export interface ApprovePhaseDeps {
  readonly projects: ProjectRepository;
  readonly phases: PhaseRepository;
  readonly claims: ClaimRepository;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

interface Approval {
  readonly phase: Phase;
  readonly claim?: Claim;
}

function resolveComment(comment: string | undefined): Result<string | undefined, ApplicationError> {
  if (comment === undefined) return ok(undefined);
  const parsed = parseTextField(comment, 'comment', 0, 500);
  if (!parsed.ok) return parsed;
  return ok(parsed.value.length === 0 ? undefined : parsed.value);
}

export class ApprovePhase {
  constructor(private readonly deps: ApprovePhaseDeps) {}

  async execute(command: ApprovePhaseCommand): Promise<Result<ApprovePhaseOutput, ApplicationError>> {
    const phaseId = fromDomain(parsePhaseId(command.phaseId));
    if (!phaseId.ok) return phaseId;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const comment = resolveComment(command.comment);
    if (!comment.ok) return comment;
    const phase = await loadPhase(this.deps.phases, phaseId.value);
    if (!phase.ok) return phase;
    const owner = await requireManagerOwnsPhase(this.deps.projects, command.actor, phase.value);
    if (!owner.ok) return owner;
    const nextPhase = transitionPhase(phase.value, 'Approve', instant.value.iso);
    if (!nextPhase.ok) return nextPhase;
    const closed = await this.closeClaim(phase.value.id, instant.value.iso);
    if (!closed.ok) return closed;
    const approval: Approval = {
      phase: nextPhase.value,
      ...(closed.value === null ? {} : { claim: closed.value }),
    };
    return this.persist(command.actor, approval, comment.value, instant.value);
  }

  private async closeClaim(
    phaseId: Phase['id'],
    nowIso: string,
  ): Promise<Result<Claim | null, ApplicationError>> {
    const active = await this.deps.claims.findActiveByPhaseId(phaseId);
    if (!active.ok) return active;
    if (active.value === null) return ok(null);
    const closed = withClaimClosed(active.value, 'completed', nowIso);
    if (!closed.ok) return err(toApplicationError(closed.error));
    return ok(closed.value);
  }

  private async persist(
    actor: Actor,
    approval: Approval,
    comment: string | undefined,
    instant: Instant,
  ): Promise<Result<ApprovePhaseOutput, ApplicationError>> {
    return executeWithEvents(this.deps, (events) => this.apply(actor, approval, comment, instant, events));
  }

  private async apply(
    actor: Actor,
    approval: Approval,
    comment: string | undefined,
    instant: Instant,
    events: DomainEvent[],
  ): Promise<Result<ApprovePhaseOutput, ApplicationError>> {
    const claim = await this.saveClaim(approval.claim);
    if (!claim.ok) return claim;
    const savedPhase = await this.deps.phases.update(approval.phase);
    if (!savedPhase.ok) return savedPhase;
    const audited = await this.audit(actor, savedPhase.value, comment, instant.iso);
    if (!audited.ok) return audited;
    this.emit(events, savedPhase.value.id, actor.id, comment, instant.iso);
    return ok({
      phase: savedPhase.value,
      ...(claim.value === undefined ? {} : { claim: claim.value }),
    });
  }

  private async saveClaim(claim: Claim | undefined): Promise<Result<Claim | undefined, ApplicationError>> {
    if (claim === undefined) return ok(undefined);
    const updated = await this.deps.claims.update(claim);
    if (!updated.ok) return updated;
    return ok(updated.value);
  }

  private async audit(
    actor: Actor,
    phase: Phase,
    comment: string | undefined,
    nowIso: string,
  ): Promise<Result<void, ApplicationError>> {
    return appendAudit(this.deps, {
      actorId: actor.id,
      action: 'phase.approved',
      entityType: 'phase',
      entityId: phase.id,
      occurredAt: nowIso,
      metadata: {
        projectId: phase.projectId,
        ...(comment === undefined ? {} : { comment }),
      },
    });
  }

  private emit(
    events: DomainEvent[],
    phaseId: Phase['id'],
    managerId: Actor['id'],
    comment: string | undefined,
    nowIso: string,
  ): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(
      createPhaseApprovedEvent(meta, {
        phaseId,
        managerId,
        ...(comment === undefined ? {} : { comment }),
      }),
    );
  }
}
