import {
  createClaim,
  createPhase,
  createProject,
  type Claim,
  type ClaimId,
  type Phase,
  type PhaseId,
  type Project,
  type ProjectId,
  type Role,
  type UserId,
} from '@conductor/domain';

import type { Actor, ClaimLease } from '../../src/index';
import {
  FakeAuditRepository,
  FakeClaimLease,
  FakeClaimRepository,
  FakeClock,
  FakeEventBus,
  FakePhaseRepository,
  FakeProjectRepository,
  FakeUnitOfWork,
  SequentialIdGenerator,
} from './fakes';

export const NOW_ISO = '2026-12-19T10:00:00.000Z';
export const LATER_ISO = '2026-12-19T10:05:00.000Z';
export const LEASE_ISO = '2026-12-19T10:15:00.000Z';

export const MANAGER_ID = '00000000-0000-4000-8000-000000000101' as UserId;
export const OTHER_MANAGER_ID = '00000000-0000-4000-8000-000000000102' as UserId;
export const DEVELOPER_ID = '00000000-0000-4000-8000-000000000103' as UserId;
export const OTHER_DEVELOPER_ID = '00000000-0000-4000-8000-000000000104' as UserId;
export const PROJECT_ID = '00000000-0000-4000-8000-000000000201' as ProjectId;
export const OTHER_PROJECT_ID = '00000000-0000-4000-8000-000000000202' as ProjectId;
export const PHASE_ID = '00000000-0000-4000-8000-000000000301' as PhaseId;
export const PHASE_ID_2 = '00000000-0000-4000-8000-000000000302' as PhaseId;
export const PHASE_ID_3 = '00000000-0000-4000-8000-000000000303' as PhaseId;
export const CLAIM_ID = '00000000-0000-4000-8000-000000000401' as ClaimId;

function unwrap<T>(
  result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown },
): T {
  if (!result.ok) throw new Error('invalid test fixture');
  return result.value;
}

export interface TestContext {
  readonly clock: FakeClock;
  readonly ids: SequentialIdGenerator;
  readonly projects: FakeProjectRepository;
  readonly phases: FakePhaseRepository;
  readonly claims: FakeClaimRepository;
  readonly audit: FakeAuditRepository;
  readonly lease: FakeClaimLease;
  readonly events: FakeEventBus;
  readonly uow: FakeUnitOfWork;
}

export function createTestContext(nowIso = NOW_ISO): TestContext {
  const clock = new FakeClock(nowIso);
  const ids = new SequentialIdGenerator();
  const projects = new FakeProjectRepository();
  const phases = new FakePhaseRepository();
  const claims = new FakeClaimRepository();
  const audit = new FakeAuditRepository();
  const lease = new FakeClaimLease(ids);
  const events = new FakeEventBus();
  const uow = new FakeUnitOfWork([projects, phases, claims, audit]);
  return { clock, ids, projects, phases, claims, audit, lease, events, uow };
}

export function mutationDeps(ctx: TestContext) {
  return {
    audit: ctx.audit,
    uow: ctx.uow,
    eventBus: ctx.events,
    clock: ctx.clock,
    ids: ctx.ids,
  };
}

export function anActor(role: Role, id: UserId): Actor {
  return { id, role };
}

export const MANAGER = anActor('manager', MANAGER_ID);
export const OTHER_MANAGER = anActor('manager', OTHER_MANAGER_ID);
export const DEVELOPER = anActor('developer', DEVELOPER_ID);
export const OTHER_DEVELOPER = anActor('developer', OTHER_DEVELOPER_ID);

export function makeProject(overrides: Partial<Project> = {}): Project {
  const base = unwrap(
    createProject({
      id: PROJECT_ID,
      managerId: MANAGER_ID,
      title: 'Conductor',
      brief: 'Build a project manager for agents',
      repoUrl: 'https://github.com/example/conductor',
      visibility: 'public',
      sparksBudget: 100,
      now: NOW_ISO,
    }),
  );
  return { ...base, ...overrides };
}

export function makePhase(overrides: Partial<Phase> = {}): Phase {
  const base = unwrap(
    createPhase({
      id: PHASE_ID,
      projectId: PROJECT_ID,
      title: 'Domain core',
      goal: 'Implement the domain layer',
      slug: 'domain-core',
      status: 'published',
      dependsOn: [],
      acceptanceCriteria: ['Tests pass'],
      order: 0,
      now: NOW_ISO,
    }),
  );
  return { ...base, ...overrides };
}

export function makeClaim(overrides: Partial<Claim> = {}): Claim {
  const base = unwrap(
    createClaim({
      id: CLAIM_ID,
      phaseId: PHASE_ID,
      developerId: DEVELOPER_ID,
      claimedAt: NOW_ISO,
      leaseExpiresAt: LEASE_ISO,
    }),
  );
  return { ...base, ...overrides };
}

export function makeLease(overrides: Partial<ClaimLease> = {}): ClaimLease {
  return {
    claimId: CLAIM_ID,
    phaseId: PHASE_ID,
    developerId: DEVELOPER_ID,
    acquiredAt: new Date(NOW_ISO),
    expiresAt: new Date(LEASE_ISO),
    ...overrides,
  };
}

export function seedProject(ctx: TestContext, project: Project = makeProject()): Project {
  ctx.projects.seed(project);
  return project;
}

export function seedPhase(ctx: TestContext, phase: Phase = makePhase()): Phase {
  ctx.phases.seed(phase);
  return phase;
}

export function seedBasics(
  ctx: TestContext,
  phaseOverrides: Partial<Phase> = {},
): { project: Project; phase: Phase } {
  const project = seedProject(ctx);
  const phase = seedPhase(ctx, makePhase(phaseOverrides));
  return { project, phase };
}

export function seedClaimWithLease(
  ctx: TestContext,
  claimOverrides: Partial<Claim> = {},
  leaseOverrides: Partial<ClaimLease> = {},
): Claim {
  const claim = makeClaim(claimOverrides);
  ctx.claims.seed(claim);
  ctx.lease.seed(
    makeLease({
      claimId: claim.id,
      phaseId: claim.phaseId,
      developerId: claim.developerId,
      ...leaseOverrides,
    }),
  );
  return claim;
}
