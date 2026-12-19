import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import { parseProjectId, parseUserId, type ProjectId, type UserId } from '../value-objects/ids';
import { parseProjectVisibility, type ProjectVisibility } from '../value-objects/project-visibility';
import { parseSparkAmount, type SparkAmount } from '../value-objects/sparks';
import { parseBoundedText } from '../value-objects/text';
import { parseTimestamp } from '../value-objects/timestamp';

export interface Project {
  readonly id: ProjectId;
  readonly managerId: UserId;
  readonly title: string;
  readonly brief: string;
  readonly repoUrl: string;
  readonly visibility: ProjectVisibility;
  readonly sparksBudget: SparkAmount;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface CreateProjectInput {
  readonly id: string;
  readonly managerId: string;
  readonly title: string;
  readonly brief: string;
  readonly repoUrl: string;
  readonly visibility: string;
  readonly sparksBudget: number;
  readonly now: string;
}

interface ProjectIdentity {
  readonly id: ProjectId;
  readonly managerId: UserId;
  readonly visibility: ProjectVisibility;
}

interface ProjectDetails {
  readonly title: string;
  readonly brief: string;
  readonly repoUrl: string;
  readonly sparksBudget: SparkAmount;
  readonly now: string;
}

const REPO_URL_PATTERN = /^(?:https?:\/\/|ssh:\/\/|git@)[^\s]+$/;

function parseRepoUrl(value: string): Result<string, ValidationError> {
  const parsed = parseBoundedText(value, 'repoUrl', 1, 2048);
  if (!parsed.ok) return parsed;
  if (!REPO_URL_PATTERN.test(parsed.value)) {
    return err(validationError('repoUrl', 'Expected a valid repository URL'));
  }
  return parsed;
}

function parseProjectIdentity(input: CreateProjectInput): Result<ProjectIdentity, ValidationError> {
  const id = parseProjectId(input.id);
  if (!id.ok) return err(id.error);
  const managerId = parseUserId(input.managerId);
  if (!managerId.ok) return err(managerId.error);
  const visibility = parseProjectVisibility(input.visibility);
  if (!visibility.ok) return err(visibility.error);
  return ok({ id: id.value, managerId: managerId.value, visibility: visibility.value });
}

function parseProjectDetails(input: CreateProjectInput): Result<ProjectDetails, ValidationError> {
  const title = parseBoundedText(input.title, 'title', 1, 120);
  if (!title.ok) return err(title.error);
  const brief = parseBoundedText(input.brief, 'brief', 1, 5000);
  if (!brief.ok) return err(brief.error);
  const repoUrl = parseRepoUrl(input.repoUrl);
  if (!repoUrl.ok) return err(repoUrl.error);
  const sparksBudget = parseSparkAmount(input.sparksBudget, 'sparksBudget');
  if (!sparksBudget.ok) return err(sparksBudget.error);
  const now = parseTimestamp(input.now, 'now');
  if (!now.ok) return err(now.error);
  return ok({
    title: title.value,
    brief: brief.value,
    repoUrl: repoUrl.value,
    sparksBudget: sparksBudget.value,
    now: now.value,
  });
}

export function createProject(input: CreateProjectInput): Result<Project, ValidationError> {
  const identity = parseProjectIdentity(input);
  if (!identity.ok) return identity;
  const details = parseProjectDetails(input);
  if (!details.ok) return details;
  return ok(
    Object.freeze({
      ...identity.value,
      title: details.value.title,
      brief: details.value.brief,
      repoUrl: details.value.repoUrl,
      sparksBudget: details.value.sparksBudget,
      createdAt: details.value.now,
      updatedAt: details.value.now,
      version: 1,
    }),
  );
}
