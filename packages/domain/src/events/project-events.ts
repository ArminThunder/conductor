import type { UserId } from '../value-objects/ids';
import type { ProjectVisibility } from '../value-objects/project-visibility';
import { createDomainEvent, type DomainEventEnvelope, type EventMeta } from './envelope';

export interface ProjectCreatedPayload {
  readonly managerId: UserId;
  readonly title: string;
  readonly visibility: ProjectVisibility;
}

export type ProjectCreatedEvent = DomainEventEnvelope<'project.created', ProjectCreatedPayload>;

export function createProjectCreatedEvent(
  meta: EventMeta,
  payload: ProjectCreatedPayload,
): ProjectCreatedEvent {
  return createDomainEvent('project.created', meta, payload);
}
