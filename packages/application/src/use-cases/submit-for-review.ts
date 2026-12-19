import {
  createPhaseSubmittedEvent,
  parseBranchName,
  parsePhaseId,
  validateClaimOwnership,
  type DomainEvent,
  type Phase,
} from '@conductor/domain';

import type { Actor } from '../dto/actor';
import type { SubmitForReviewCommand, SubmitForReviewOutput } from '../dto/phase-commands';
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
import { parseTextField, parseWebUrl } from './support/validation';
import { loadActiveClaim, loadPhase, requireDeveloper, transitionPhase } from './support/workflow';

export interface SubmitForReviewDeps {
  readonly phases: PhaseRepository;
  readonly claims: ClaimRepository;
  readonly audit: AuditLogRepository;
  readonly uow: UnitOfWorkPort;
  readonly eventBus: EventBusPort;
  readonly clock: ClockPort;
  readonly ids: IdPort;
}

interface Submission {
  readonly summary: string;
  readonly branch: string;
  readonly prUrl: string;
}

function parseSubmission(command: SubmitForReviewCommand): Result<Submission, ApplicationError> {
  const summary = parseTextField(command.summary, 'summary', 1, 2000);
  if (!summary.ok) return summary;
  const branch = fromDomain(parseBranchName(command.branch));
  if (!branch.ok) return branch;
  const prUrl = parseWebUrl(command.prUrl, 'prUrl');
  if (!prUrl.ok) return prUrl;
  return ok({ summary: summary.value, branch: branch.value, prUrl: prUrl.value });
}

export class SubmitForReview {
  constructor(private readonly deps: SubmitForReviewDeps) {}

  async execute(command: SubmitForReviewCommand): Promise<Result<SubmitForReviewOutput, ApplicationError>> {
    const phaseId = fromDomain(parsePhaseId(command.phaseId));
    if (!phaseId.ok) return phaseId;
    const role = requireDeveloper(command.actor, 'submit phases for review');
    if (!role.ok) return role;
    const instant = currentInstant(this.deps.clock);
    if (!instant.ok) return instant;
    const submission = parseSubmission(command);
    if (!submission.ok) return submission;
    const phase = await loadPhase(this.deps.phases, phaseId.value);
    if (!phase.ok) return phase;
    const active = await loadActiveClaim(this.deps.claims, phase.value.id);
    if (!active.ok) return active;
    const ownership = validateClaimOwnership(active.value, command.actor.id, instant.value.iso);
    if (!ownership.ok) return err(toApplicationError(ownership.error));
    const nextPhase = transitionPhase(phase.value, 'Submit', instant.value.iso);
    if (!nextPhase.ok) return nextPhase;
    return this.persist(command.actor, nextPhase.value, submission.value, instant.value);
  }

  private async persist(
    actor: Actor,
    phase: Phase,
    submission: Submission,
    instant: Instant,
  ): Promise<Result<SubmitForReviewOutput, ApplicationError>> {
    return executeWithEvents(this.deps, async (events) => {
      const saved = await this.deps.phases.update(phase);
      if (!saved.ok) return saved;
      const audited = await appendAudit(this.deps, {
        actorId: actor.id,
        action: 'phase.submitted',
        entityType: 'phase',
        entityId: saved.value.id,
        occurredAt: instant.iso,
        metadata: { branch: submission.branch, prUrl: submission.prUrl },
      });
      if (!audited.ok) return audited;
      this.emit(events, saved.value.id, actor.id, submission, instant.iso);
      return ok({ phase: saved.value });
    });
  }

  private emit(
    events: DomainEvent[],
    phaseId: Phase['id'],
    developerId: Actor['id'],
    submission: Submission,
    nowIso: string,
  ): void {
    const meta = eventMeta(this.deps.ids, phaseId, nowIso);
    events.push(
      createPhaseSubmittedEvent(meta, {
        phaseId,
        developerId,
        summary: submission.summary,
        branch: submission.branch,
        prUrl: submission.prUrl,
      }),
    );
  }
}
