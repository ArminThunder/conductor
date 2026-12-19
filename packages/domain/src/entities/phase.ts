import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import { parsePhaseId, parseProjectId, type PhaseId, type ProjectId } from '../value-objects/ids';
import { parseNonNegativeSafeInt } from '../value-objects/numbers';
import { parsePhaseStatus, type PhaseStatus } from '../value-objects/phase-status';
import { parseBoundedText, parseSlug } from '../value-objects/text';
import { parseTimestamp } from '../value-objects/timestamp';

export interface Phase {
  readonly id: PhaseId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly goal: string;
  readonly slug: string;
  readonly status: PhaseStatus;
  readonly dependsOn: readonly PhaseId[];
  readonly acceptanceCriteria: readonly string[];
  readonly order: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface CreatePhaseInput {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly goal: string;
  readonly slug: string;
  readonly status?: string;
  readonly dependsOn?: readonly string[];
  readonly acceptanceCriteria?: readonly string[];
  readonly order?: number;
  readonly now: string;
}

const MAX_DEPENDENCIES = 50;
const MAX_ACCEPTANCE_CRITERIA = 50;
const MAX_CRITERION_LENGTH = 500;

interface PhaseIdentity {
  readonly id: PhaseId;
  readonly projectId: ProjectId;
}

interface PhaseCopy {
  readonly title: string;
  readonly goal: string;
  readonly slug: string;
}

interface PhasePlan {
  readonly dependsOn: readonly PhaseId[];
  readonly acceptanceCriteria: readonly string[];
  readonly order: number;
}

interface PhaseStatusAndTime {
  readonly status: PhaseStatus;
  readonly now: string;
}

function parsePhaseIdentity(input: CreatePhaseInput): Result<PhaseIdentity, ValidationError> {
  const id = parsePhaseId(input.id);
  if (!id.ok) return err(id.error);
  const projectId = parseProjectId(input.projectId);
  if (!projectId.ok) return err(projectId.error);
  return ok({ id: id.value, projectId: projectId.value });
}

function parsePhaseCopy(input: CreatePhaseInput): Result<PhaseCopy, ValidationError> {
  const title = parseBoundedText(input.title, 'title', 1, 160);
  if (!title.ok) return err(title.error);
  const goal = parseBoundedText(input.goal, 'goal', 1, 4000);
  if (!goal.ok) return err(goal.error);
  const slug = parseSlug(input.slug, 'slug');
  if (!slug.ok) return err(slug.error);
  return ok({ title: title.value, goal: goal.value, slug: slug.value });
}

function parseDependencies(
  phaseId: PhaseId,
  rawDependencies: readonly string[] | undefined,
): Result<readonly PhaseId[], ValidationError> {
  const values = rawDependencies ?? [];
  if (values.length > MAX_DEPENDENCIES) {
    return err(validationError('dependsOn', `Expected at most ${String(MAX_DEPENDENCIES)} dependencies`));
  }
  const parsed: PhaseId[] = [];
  for (const raw of values) {
    const dependency = parsePhaseId(raw);
    if (!dependency.ok) return err(dependency.error);
    if (dependency.value === phaseId) {
      return err(validationError('dependsOn', 'A phase cannot depend on itself'));
    }
    if (parsed.includes(dependency.value)) {
      return err(validationError('dependsOn', 'Dependencies must be unique'));
    }
    parsed.push(dependency.value);
  }
  return ok(Object.freeze(parsed));
}

function parseAcceptanceCriteria(
  rawCriteria: readonly string[] | undefined,
): Result<readonly string[], ValidationError> {
  const values = rawCriteria ?? [];
  if (values.length > MAX_ACCEPTANCE_CRITERIA) {
    return err(validationError('acceptanceCriteria', 'Too many acceptance criteria'));
  }
  const parsed: string[] = [];
  for (const value of values) {
    const criterion = parseBoundedText(value, 'acceptanceCriteria', 1, MAX_CRITERION_LENGTH);
    if (!criterion.ok) return err(criterion.error);
    parsed.push(criterion.value);
  }
  return ok(Object.freeze(parsed));
}

function parsePhasePlan(phaseId: PhaseId, input: CreatePhaseInput): Result<PhasePlan, ValidationError> {
  const dependsOn = parseDependencies(phaseId, input.dependsOn);
  if (!dependsOn.ok) return err(dependsOn.error);
  const acceptanceCriteria = parseAcceptanceCriteria(input.acceptanceCriteria);
  if (!acceptanceCriteria.ok) return err(acceptanceCriteria.error);
  const order = parseNonNegativeSafeInt(input.order ?? 0, 'order');
  if (!order.ok) return err(order.error);
  return ok({
    dependsOn: dependsOn.value,
    acceptanceCriteria: acceptanceCriteria.value,
    order: order.value,
  });
}

function parsePhaseStatusAndTime(input: CreatePhaseInput): Result<PhaseStatusAndTime, ValidationError> {
  const status = parsePhaseStatus(input.status ?? 'draft');
  if (!status.ok) return err(status.error);
  const now = parseTimestamp(input.now, 'now');
  if (!now.ok) return err(now.error);
  return ok({ status: status.value, now: now.value });
}

export function createPhase(input: CreatePhaseInput): Result<Phase, ValidationError> {
  const identity = parsePhaseIdentity(input);
  if (!identity.ok) return identity;
  const copy = parsePhaseCopy(input);
  if (!copy.ok) return copy;
  const plan = parsePhasePlan(identity.value.id, input);
  if (!plan.ok) return plan;
  const state = parsePhaseStatusAndTime(input);
  if (!state.ok) return state;
  return ok(
    Object.freeze({
      ...identity.value,
      ...copy.value,
      ...plan.value,
      status: state.value.status,
      createdAt: state.value.now,
      updatedAt: state.value.now,
      version: 1,
    }),
  );
}

export function withPhaseStatus(
  phase: Phase,
  status: PhaseStatus,
  now: string,
): Result<Phase, ValidationError> {
  const parsedNow = parseTimestamp(now, 'now');
  if (!parsedNow.ok) return err(parsedNow.error);
  return ok(
    Object.freeze({
      ...phase,
      status,
      updatedAt: parsedNow.value,
      version: phase.version + 1,
    }),
  );
}
