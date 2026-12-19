import { parseBoundedText } from '@conductor/domain';

import { validationFailed, type ApplicationError } from '../../errors';
import { err, type Result } from '../../result';
import { fromDomain } from './domain-result';

const WEB_URL_PATTERN = /^https?:\/\/[^\s]+$/;

export function parseTextField(
  value: string,
  field: string,
  minLength: number,
  maxLength: number,
): Result<string, ApplicationError> {
  return fromDomain(parseBoundedText(value, field, minLength, maxLength));
}

export function parseWebUrl(
  value: string,
  field: string,
  maxLength = 2048,
): Result<string, ApplicationError> {
  const parsed = parseTextField(value, field, 1, maxLength);
  if (!parsed.ok) return parsed;
  if (!WEB_URL_PATTERN.test(parsed.value)) {
    return err(validationFailed(`${field} must be an http(s) URL`, field));
  }
  return parsed;
}
