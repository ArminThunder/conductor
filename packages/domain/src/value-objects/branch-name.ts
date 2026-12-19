import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

export type BranchName = string & { readonly __brand: 'BranchName' };

const BRANCH_PATTERN = /^phase\/P\d+-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_BRANCH_LENGTH = 120;

export function parseBranchName(value: string): Result<BranchName, ValidationError> {
  if (value.length === 0 || value.length > MAX_BRANCH_LENGTH || !BRANCH_PATTERN.test(value)) {
    return err(validationError('branch', 'Expected a branch name matching phase/Pn-slug'));
  }
  return ok(value as BranchName);
}
