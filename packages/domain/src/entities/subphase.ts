import type { ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import { parsePhaseId, parseSubphaseId, type PhaseId, type SubphaseId } from '../value-objects/ids';
import { parseNonNegativeSafeInt } from '../value-objects/numbers';
import { parseBoundedText } from '../value-objects/text';
import { parseTimestamp } from '../value-objects/timestamp';

export interface Subphase {
  readonly id: SubphaseId;
  readonly phaseId: PhaseId;
  readonly title: string;
  readonly description: string;
  readonly order: number;
  readonly completed: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface CreateSubphaseInput {
  readonly id: string;
  readonly phaseId: string;
  readonly title: string;
  readonly description: string;
  readonly order: number;
  readonly completed?: boolean;
  readonly now: string;
}

interface SubphaseIdentity {
  readonly id: SubphaseId;
  readonly phaseId: PhaseId;
}

interface SubphaseDetails {
  readonly title: string;
  readonly description: string;
  readonly order: number;
  readonly now: string;
}

function parseSubphaseIdentity(input: CreateSubphaseInput): Result<SubphaseIdentity, ValidationError> {
  const id = parseSubphaseId(input.id);
  if (!id.ok) return err(id.error);
  const phaseId = parsePhaseId(input.phaseId);
  if (!phaseId.ok) return err(phaseId.error);
  return ok({ id: id.value, phaseId: phaseId.value });
}

function parseSubphaseDetails(input: CreateSubphaseInput): Result<SubphaseDetails, ValidationError> {
  const title = parseBoundedText(input.title, 'title', 1, 160);
  if (!title.ok) return err(title.error);
  const description = parseBoundedText(input.description, 'description', 0, 2000);
  if (!description.ok) return err(description.error);
  const order = parseNonNegativeSafeInt(input.order, 'order');
  if (!order.ok) return err(order.error);
  const now = parseTimestamp(input.now, 'now');
  if (!now.ok) return err(now.error);
  return ok({ title: title.value, description: description.value, order: order.value, now: now.value });
}

export function createSubphase(input: CreateSubphaseInput): Result<Subphase, ValidationError> {
  const identity = parseSubphaseIdentity(input);
  if (!identity.ok) return identity;
  const details = parseSubphaseDetails(input);
  if (!details.ok) return details;
  return ok(
    Object.freeze({
      ...identity.value,
      title: details.value.title,
      description: details.value.description,
      order: details.value.order,
      completed: input.completed ?? false,
      createdAt: details.value.now,
      updatedAt: details.value.now,
      version: 1,
    }),
  );
}

export function withSubphaseCompletion(
  subphase: Subphase,
  completed: boolean,
  now: string,
): Result<Subphase, ValidationError> {
  const parsedNow = parseTimestamp(now, 'now');
  if (!parsedNow.ok) return err(parsedNow.error);
  return ok(
    Object.freeze({
      ...subphase,
      completed,
      updatedAt: parsedNow.value,
      version: subphase.version + 1,
    }),
  );
}
