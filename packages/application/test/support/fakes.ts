import type {
  Claim,
  ClaimId,
  DomainEvent,
  Phase,
  PhaseId,
  Project,
  ProjectId,
  UserId,
} from '@conductor/domain';

import {
  claimConflict,
  err,
  forbidden,
  leaseExpired,
  notFound,
  ok,
  type ApplicationError,
  type AuditLogEntry,
  type AuditLogQuery,
  type AuditLogRepository,
  type ClaimLease,
  type ClaimLeasePort,
  type ClaimRepository,
  type ClockPort,
  type EventBusPort,
  type IdPort,
  type MutableRepository,
  type Page,
  type PageRequest,
  type PhaseRepository,
  type ProjectRepository,
  type Result,
  type UnitOfWorkPort,
} from '../../src/index';
import { DEFAULT_PAGE_LIMIT } from '../../src/dto/pagination';

export interface Snapshotable {
  snapshot(): unknown;
  restore(state: unknown): void;
}

export class FailureInjector {
  private readonly queues = new Map<string, ApplicationError[]>();

  failNext(operation: string, error: ApplicationError): void {
    const queue = this.queues.get(operation) ?? [];
    queue.push(error);
    this.queues.set(operation, queue);
  }

  take(operation: string): ApplicationError | undefined {
    const queue = this.queues.get(operation);
    if (queue === undefined || queue.length === 0) return undefined;
    return queue.shift();
  }
}

export class SequentialIdGenerator implements IdPort {
  private counter: number;
  readonly generated: string[] = [];

  constructor(start = 1) {
    this.counter = start;
  }

  newId(): string {
    const id = `00000000-0000-4000-8000-${String(this.counter).padStart(12, '0')}`;
    this.counter += 1;
    this.generated.push(id);
    return id;
  }
}

export class FakeClock implements ClockPort {
  private currentMs: number;

  constructor(iso = '2026-12-19T10:00:00.000Z') {
    this.currentMs = Date.parse(iso);
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  set(iso: string): void {
    this.currentMs = Date.parse(iso);
  }

  advance(ms: number): void {
    this.currentMs += ms;
  }

  invalidate(): void {
    this.currentMs = Number.NaN;
  }
}

export class MemoryRepository<T extends { readonly id: string }, TId extends string = T['id']>
  implements MutableRepository<T, TId>, Snapshotable
{
  readonly store = new Map<string, T>();
  readonly failures = new FailureInjector();

  constructor(initial: readonly T[] = []) {
    this.seed(...initial);
  }

  failNext(operation: string, error: ApplicationError): void {
    this.failures.failNext(operation, error);
  }

  seed(...entities: readonly T[]): void {
    for (const entity of entities) this.store.set(entity.id, entity);
  }

  all(): readonly T[] {
    return [...this.store.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  snapshot(): unknown {
    return new Map(this.store);
  }

  restore(state: unknown): void {
    this.store.clear();
    const snapshot = state as ReadonlyMap<string, T>;
    for (const [id, entity] of snapshot) this.store.set(id, entity);
  }

  protected takeError(operation: string): ApplicationError | undefined {
    return this.failures.take(operation);
  }

  async findById(id: TId): Promise<Result<T | null, ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('findById');
    if (failure !== undefined) return err(failure);
    return ok(this.store.get(id) ?? null);
  }

  async create(entity: T): Promise<Result<T, ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('create');
    if (failure !== undefined) return err(failure);
    if (this.store.has(entity.id)) {
      return err({ code: 'conflict', message: `Duplicate id ${entity.id}` });
    }
    this.store.set(entity.id, entity);
    return ok(entity);
  }

  async update(entity: T): Promise<Result<T, ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('update');
    if (failure !== undefined) return err(failure);
    if (!this.store.has(entity.id)) return err(notFound('Resource', entity.id));
    this.store.set(entity.id, entity);
    return ok(entity);
  }

  async delete(id: TId): Promise<Result<void, ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('delete');
    if (failure !== undefined) return err(failure);
    if (!this.store.has(id)) return err(notFound('Resource', id));
    this.store.delete(id);
    return ok(undefined);
  }

  async list(page?: PageRequest): Promise<Result<Page<T>, ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('list');
    if (failure !== undefined) return err(failure);
    return ok(paginate(this.all(), page));
  }
}

export function paginate<T>(items: readonly T[], page?: PageRequest): Page<T> {
  const limit = page?.limit ?? DEFAULT_PAGE_LIMIT;
  const offset = page?.offset ?? 0;
  return { items: items.slice(offset, offset + limit), total: items.length, limit, offset };
}

export class FakeProjectRepository
  extends MemoryRepository<Project, ProjectId>
  implements ProjectRepository {}

export class FakePhaseRepository extends MemoryRepository<Phase, PhaseId> implements PhaseRepository {
  async findByIds(ids: readonly PhaseId[]): Promise<Result<readonly Phase[], ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('findByIds');
    if (failure !== undefined) return err(failure);
    const found: Phase[] = [];
    for (const id of ids) {
      const phase = this.store.get(id);
      if (phase !== undefined) found.push(phase);
    }
    return ok(found);
  }

  async listByProject(projectId: ProjectId): Promise<Result<readonly Phase[], ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('listByProject');
    if (failure !== undefined) return err(failure);
    const phases = this.all().filter((phase) => phase.projectId === projectId);
    return ok(phases);
  }
}

export class FakeClaimRepository extends MemoryRepository<Claim, ClaimId> implements ClaimRepository {
  async findActiveByPhaseId(phaseId: PhaseId): Promise<Result<Claim | null, ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('findActiveByPhaseId');
    if (failure !== undefined) return err(failure);
    const active = this.all().find((claim) => claim.phaseId === phaseId && claim.status === 'active');
    return ok(active ?? null);
  }

  async listByDeveloper(
    developerId: UserId,
    page?: PageRequest,
  ): Promise<Result<Page<Claim>, ApplicationError>> {
    await Promise.resolve();
    const failure = this.takeError('listByDeveloper');
    if (failure !== undefined) return err(failure);
    const items = this.all().filter((claim) => claim.developerId === developerId);
    return ok(paginate(items, page));
  }
}

export class FakeAuditRepository implements AuditLogRepository, Snapshotable {
  readonly entries: AuditLogEntry[] = [];
  readonly failures = new FailureInjector();

  failNext(operation: string, error: ApplicationError): void {
    this.failures.failNext(operation, error);
  }

  snapshot(): unknown {
    return [...this.entries];
  }

  restore(state: unknown): void {
    const snapshot = state as readonly AuditLogEntry[];
    this.entries.length = 0;
    this.entries.push(...snapshot);
  }

  async append(entry: AuditLogEntry): Promise<Result<AuditLogEntry, ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('append');
    if (failure !== undefined) return err(failure);
    this.entries.push(entry);
    return ok(entry);
  }

  async list(query?: AuditLogQuery): Promise<Result<Page<AuditLogEntry>, ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('list');
    if (failure !== undefined) return err(failure);
    const items = this.entries.filter((entry) => {
      if (query?.actorId !== undefined && entry.actorId !== query.actorId) return false;
      if (query?.action !== undefined && entry.action !== query.action) return false;
      if (query?.entityType !== undefined && entry.entityType !== query.entityType) return false;
      if (query?.entityId !== undefined && entry.entityId !== query.entityId) return false;
      return true;
    });
    return ok(paginate(items, query?.page));
  }
}

export class FakeClaimLease implements ClaimLeasePort {
  readonly leases = new Map<ClaimId, ClaimLease>();
  readonly failures = new FailureInjector();
  private nextAcquireExpiry: Date | undefined;
  private nextRenewExpiry: Date | undefined;

  constructor(private readonly ids: IdPort) {}

  failNext(operation: string, error: ApplicationError): void {
    this.failures.failNext(operation, error);
  }

  forceNextAcquireExpiry(expiresAt: Date): void {
    this.nextAcquireExpiry = expiresAt;
  }

  forceNextRenewExpiry(expiresAt: Date): void {
    this.nextRenewExpiry = expiresAt;
  }

  seed(lease: ClaimLease): void {
    this.leases.set(lease.claimId, lease);
  }

  all(): readonly ClaimLease[] {
    return [...this.leases.values()];
  }

  async acquire(
    phaseId: PhaseId,
    developerId: UserId,
    ttlMs: number,
    now: Date,
  ): Promise<Result<ClaimLease, ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('acquire');
    if (failure !== undefined) return err(failure);
    const current = [...this.leases.values()];
    const active = current.find(
      (lease) => lease.phaseId === phaseId && lease.expiresAt.getTime() > now.getTime(),
    );
    if (active !== undefined) return err(claimConflict(phaseId));
    for (const lease of current) {
      if (lease.phaseId === phaseId && lease.expiresAt.getTime() <= now.getTime()) {
        this.leases.delete(lease.claimId);
      }
    }
    const expiry = this.nextAcquireExpiry ?? new Date(now.getTime() + ttlMs);
    this.nextAcquireExpiry = undefined;
    const lease: ClaimLease = {
      claimId: this.ids.newId() as ClaimId,
      phaseId,
      developerId,
      acquiredAt: new Date(now.getTime()),
      expiresAt: new Date(expiry.getTime()),
    };
    this.leases.set(lease.claimId, lease);
    return ok(lease);
  }

  async renew(
    claimId: ClaimId,
    developerId: UserId,
    ttlMs: number,
    now: Date,
  ): Promise<Result<ClaimLease, ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('renew');
    if (failure !== undefined) return err(failure);
    const lease = this.leases.get(claimId);
    if (lease === undefined) return err(leaseExpired(undefined, 'Lease not found'));
    if (lease.developerId !== developerId) {
      return err(forbidden('Only the lease owner can renew it'));
    }
    if (lease.expiresAt.getTime() <= now.getTime()) {
      return err(leaseExpired(lease.expiresAt.toISOString()));
    }
    const expiry = this.nextRenewExpiry ?? new Date(now.getTime() + ttlMs);
    this.nextRenewExpiry = undefined;
    const renewed: ClaimLease = { ...lease, expiresAt: new Date(expiry.getTime()) };
    this.leases.set(claimId, renewed);
    return ok(renewed);
  }

  async release(claimId: ClaimId, actorId: UserId): Promise<Result<void, ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('release');
    if (failure !== undefined) return err(failure);
    const lease = this.leases.get(claimId);
    if (lease === undefined) return err(leaseExpired(undefined, 'Lease not found'));
    if (lease.developerId !== actorId) {
      return err(forbidden('Only the lease owner can release it'));
    }
    this.leases.delete(claimId);
    return ok(undefined);
  }

  async inspect(phaseId: PhaseId): Promise<Result<ClaimLease | null, ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('inspect');
    if (failure !== undefined) return err(failure);
    const lease = [...this.leases.values()].find((item) => item.phaseId === phaseId);
    return ok(lease ?? null);
  }

  async sweepExpired(now: Date): Promise<Result<readonly ClaimLease[], ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('sweepExpired');
    if (failure !== undefined) return err(failure);
    const expired = [...this.leases.values()]
      .filter((lease) => lease.expiresAt.getTime() <= now.getTime())
      .sort((a, b) => a.claimId.localeCompare(b.claimId));
    for (const lease of expired) this.leases.delete(lease.claimId);
    return ok(expired);
  }
}

export class FakeEventBus implements EventBusPort {
  readonly batches: DomainEvent[][] = [];
  readonly failures = new FailureInjector();

  failNext(error: ApplicationError): void {
    this.failures.failNext('publish', error);
  }

  all(): readonly DomainEvent[] {
    return this.batches.flat();
  }

  async publish(events: readonly DomainEvent[]): Promise<Result<void, ApplicationError>> {
    await Promise.resolve();
    const failure = this.failures.take('publish');
    if (failure !== undefined) return err(failure);
    this.batches.push([...events]);
    return ok(undefined);
  }
}

export class FakeUnitOfWork implements UnitOfWorkPort {
  readonly failures = new FailureInjector();
  runs = 0;

  constructor(private readonly targets: readonly Snapshotable[] = []) {}

  failNext(error: ApplicationError): void {
    this.failures.failNext('run', error);
  }

  async run<T>(work: () => Promise<Result<T, ApplicationError>>): Promise<Result<T, ApplicationError>> {
    this.runs += 1;
    const failure = this.failures.take('run');
    if (failure !== undefined) return err(failure);
    const snapshots = this.targets.map((target) => target.snapshot());
    const result = await work();
    if (!result.ok) {
      this.targets.forEach((target, index) => {
        target.restore(snapshots[index]);
      });
    }
    return result;
  }
}
