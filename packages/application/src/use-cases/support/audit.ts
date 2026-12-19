import type { AuditLogEntry, AuditLogRepository } from '../../ports/audit-log-repository';
import type { IdPort } from '../../ports/id';
import { err, ok, type Result } from '../../result';
import type { ApplicationError } from '../../errors';

export type NewAuditEntry = Omit<AuditLogEntry, 'id'>;

export interface AuditDeps {
  readonly audit: AuditLogRepository;
  readonly ids: IdPort;
}

export async function appendAudit(
  deps: AuditDeps,
  entry: NewAuditEntry,
): Promise<Result<void, ApplicationError>> {
  const appended = await deps.audit.append({ id: deps.ids.newId(), ...entry });
  if (!appended.ok) return err(appended.error);
  return ok(undefined);
}
