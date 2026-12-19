import type { ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import { parseEmail, type Email } from '../value-objects/email';
import { parseUserId, type UserId } from '../value-objects/ids';
import { parseRole, type Role } from '../value-objects/role';
import { parseBoundedText } from '../value-objects/text';
import { parseTimestamp } from '../value-objects/timestamp';

export interface User {
  readonly id: UserId;
  readonly email: Email;
  readonly displayName: string;
  readonly role: Role;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface CreateUserInput {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: string;
  readonly now: string;
}

export function createUser(input: CreateUserInput): Result<User, ValidationError> {
  const id = parseUserId(input.id);
  if (!id.ok) return err(id.error);
  const email = parseEmail(input.email);
  if (!email.ok) return err(email.error);
  const displayName = parseBoundedText(input.displayName, 'displayName', 1, 100);
  if (!displayName.ok) return err(displayName.error);
  const role = parseRole(input.role);
  if (!role.ok) return err(role.error);
  const now = parseTimestamp(input.now, 'now');
  if (!now.ok) return err(now.error);
  return ok(
    Object.freeze({
      id: id.value,
      email: email.value,
      displayName: displayName.value,
      role: role.value,
      createdAt: now.value,
      updatedAt: now.value,
      version: 1,
    }),
  );
}
