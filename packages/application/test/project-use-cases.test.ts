import type { Phase, PhaseId, Project } from '@conductor/domain';
import { describe, expect, it } from 'vitest';

import {
  CreateProject,
  PublishPhases,
  forbidden,
  internalError,
  type ApplicationError,
  type ApplicationErrorCode,
  type CreateProjectCommand,
  type Result,
} from '../src/index';
import {
  DEVELOPER,
  MANAGER,
  MANAGER_ID,
  NOW_ISO,
  OTHER_MANAGER,
  PHASE_ID,
  PHASE_ID_2,
  PROJECT_ID,
  createTestContext,
  makePhase,
  mutationDeps,
  seedBasics,
  seedPhase,
  seedProject,
  type TestContext,
} from './support/fixtures';

function expectErrorCode(result: Result<unknown, ApplicationError>, code: ApplicationErrorCode): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

function createProjectUseCase(ctx: TestContext): CreateProject {
  return new CreateProject({ projects: ctx.projects, ...mutationDeps(ctx) });
}

function publishUseCase(ctx: TestContext): PublishPhases {
  return new PublishPhases({ projects: ctx.projects, phases: ctx.phases, ...mutationDeps(ctx) });
}

function uniquePhaseId(offset: number): PhaseId {
  return `00000000-0000-4000-8000-${String(offset).padStart(12, '0')}` as PhaseId;
}

function createProjectCommand(overrides: Partial<CreateProjectCommand> = {}): CreateProjectCommand {
  return {
    actor: MANAGER,
    title: 'Conductor',
    brief: 'Build a project manager for agents',
    repoUrl: 'https://github.com/example/conductor',
    visibility: 'public',
    sparksBudget: 100,
    ...overrides,
  };
}

describe('CreateProject', () => {
  it('creates a project, appends audit and publishes project.created', async () => {
    const ctx = createTestContext();
    const result = await createProjectUseCase(ctx).execute(createProjectCommand());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const project: Project = result.value.project;
    expect(project.id).toBe(ctx.ids.generated[0]);
    expect(project.managerId).toBe(MANAGER_ID);
    expect(project.title).toBe('Conductor');
    expect(project.visibility).toBe('public');
    expect(project.sparksBudget).toBe(100);
    expect(ctx.projects.all()).toEqual([project]);
    expect(ctx.audit.entries).toHaveLength(1);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: MANAGER_ID,
      action: 'project.created',
      entityType: 'project',
      entityId: project.id,
      occurredAt: NOW_ISO,
      metadata: { visibility: 'public' },
    });
    expect(ctx.events.all()).toHaveLength(1);
    const event = ctx.events.all()[0];
    expect(event).toBeDefined();
    if (event === undefined) return;
    expect(event.type).toBe('project.created');
    expect(event.aggregateId).toBe(project.id);
    expect(event.occurredAt).toBe(NOW_ISO);
    expect(event.payload).toEqual({
      managerId: MANAGER_ID,
      title: 'Conductor',
      visibility: 'public',
    });
  });

  it('rejects non-managers and invalid clocks', async () => {
    const ctx = createTestContext();
    expect(await createProjectUseCase(ctx).execute(createProjectCommand({ actor: DEVELOPER }))).toEqual({
      ok: false,
      error: forbidden('Only managers can create projects'),
    });
    ctx.clock.invalidate();
    expectErrorCode(await createProjectUseCase(ctx).execute(createProjectCommand()), 'internal_error');
  });

  it('maps domain validation errors', async () => {
    const ctx = createTestContext();
    const result = await createProjectUseCase(ctx).execute(createProjectCommand({ title: '   ' }));
    expectErrorCode(result, 'validation_failed');
    if (!result.ok) expect(result.error).toMatchObject({ field: 'title' });
    expect(ctx.projects.all()).toHaveLength(0);
    expect(ctx.audit.entries).toHaveLength(0);
    expect(ctx.events.all()).toHaveLength(0);
  });

  it('propagates repository failures and rolls back audit failures', async () => {
    const ctx = createTestContext();
    ctx.projects.failNext('create', internalError('db down'));
    expect(await createProjectUseCase(ctx).execute(createProjectCommand())).toEqual({
      ok: false,
      error: internalError('db down'),
    });

    ctx.audit.failNext('append', internalError('audit down'));
    expect(await createProjectUseCase(ctx).execute(createProjectCommand())).toEqual({
      ok: false,
      error: internalError('audit down'),
    });
    expect(ctx.projects.all()).toHaveLength(0);
    expect(ctx.audit.entries).toHaveLength(0);
    expect(ctx.events.all()).toHaveLength(0);
  });

  it('propagates unit of work and event bus failures', async () => {
    const ctx = createTestContext();
    ctx.uow.failNext(internalError('tx failed'));
    expect(await createProjectUseCase(ctx).execute(createProjectCommand())).toEqual({
      ok: false,
      error: internalError('tx failed'),
    });
    expect(ctx.projects.all()).toHaveLength(0);

    ctx.events.failNext(internalError('broker down'));
    expect(await createProjectUseCase(ctx).execute(createProjectCommand())).toEqual({
      ok: false,
      error: internalError('broker down'),
    });
    expect(ctx.projects.all()).toHaveLength(1);
  });
});

describe('PublishPhases', () => {
  function seedDraftPhases(ctx: TestContext): { first: Phase; second: Phase } {
    seedProject(ctx);
    const first = seedPhase(
      ctx,
      makePhase({ id: PHASE_ID, status: 'draft', order: 0, acceptanceCriteria: ['Tests pass'] }),
    );
    const second = seedPhase(
      ctx,
      makePhase({
        id: PHASE_ID_2,
        status: 'draft',
        order: 1,
        acceptanceCriteria: ['Docs written'],
      }),
    );
    return { first, second };
  }

  it('publishes every draft phase with audit entries and a single event', async () => {
    const ctx = createTestContext();
    const { first, second } = seedDraftPhases(ctx);

    const result = await publishUseCase(ctx).execute({ actor: MANAGER, projectId: PROJECT_ID });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.projectId).toBe(PROJECT_ID);
    expect(result.value.publishedPhases).toHaveLength(2);
    expect(result.value.publishedPhases.map((phase) => phase.id)).toEqual([first.id, second.id]);
    for (const phase of result.value.publishedPhases) {
      expect(phase.status).toBe('published');
    }
    expect(ctx.phases.all().every((phase) => phase.status === 'published')).toBe(true);
    expect(ctx.audit.entries).toHaveLength(2);
    expect(ctx.audit.entries.map((entry) => entry.action)).toEqual(['phase.published', 'phase.published']);
    expect(ctx.audit.entries[0]).toMatchObject({
      actorId: MANAGER_ID,
      entityType: 'phase',
      entityId: first.id,
      metadata: { projectId: PROJECT_ID },
    });
    expect(ctx.events.all()).toHaveLength(1);
    expect(ctx.events.all()[0]?.type).toBe('phase.published');
    expect(ctx.events.all()[0]?.aggregateId).toBe(PROJECT_ID);
    expect(ctx.events.all()[0]?.payload).toEqual({ phaseIds: [first.id, second.id] });
  });

  it('validates ids and clock', async () => {
    const ctx = createTestContext();
    seedBasics(ctx);
    expectErrorCode(
      await publishUseCase(ctx).execute({ actor: MANAGER, projectId: 'not-an-id' }),
      'validation_failed',
    );
    ctx.clock.invalidate();
    expectErrorCode(
      await publishUseCase(ctx).execute({ actor: MANAGER, projectId: PROJECT_ID }),
      'internal_error',
    );
  });

  it('rejects missing projects, non-managers and non-owners', async () => {
    const ctx = createTestContext();
    expectErrorCode(
      await publishUseCase(ctx).execute({ actor: MANAGER, projectId: PROJECT_ID }),
      'not_found',
    );

    seedProject(ctx);
    expect(await publishUseCase(ctx).execute({ actor: DEVELOPER, projectId: PROJECT_ID })).toEqual({
      ok: false,
      error: forbidden('Only managers can manage projects'),
    });
    expect(await publishUseCase(ctx).execute({ actor: OTHER_MANAGER, projectId: PROJECT_ID })).toEqual({
      ok: false,
      error: forbidden('Only the project owner can manage this project'),
    });
  });

  it('rejects empty, oversized and non-draft phase lists', async () => {
    const ctx = createTestContext();
    seedProject(ctx);
    const empty = await publishUseCase(ctx).execute({ actor: MANAGER, projectId: PROJECT_ID });
    expectErrorCode(empty, 'validation_failed');
    if (!empty.ok) expect(empty.error).toMatchObject({ field: 'phases' });

    const tooMany: Phase[] = [];
    for (let index = 0; index < 201; index += 1) {
      tooMany.push(
        makePhase({
          id: uniquePhaseId(1000 + index),
          status: 'draft',
          order: index,
          acceptanceCriteria: ['Done'],
        }),
      );
    }
    ctx.phases.seed(...tooMany);
    const oversized = await publishUseCase(ctx).execute({ actor: MANAGER, projectId: PROJECT_ID });
    expectErrorCode(oversized, 'validation_failed');
    if (!oversized.ok) expect(oversized.error).toMatchObject({ field: 'phases' });

    const ctx2 = createTestContext();
    seedBasics(ctx2, { status: 'published' });
    const nonDraft = await publishUseCase(ctx2).execute({ actor: MANAGER, projectId: PROJECT_ID });
    expectErrorCode(nonDraft, 'invalid_transition');
    if (!nonDraft.ok) expect(nonDraft.error).toMatchObject({ from: 'published', command: 'Publish' });
  });

  it('requires acceptance criteria and a valid acyclic dependency graph', async () => {
    const ctx = createTestContext();
    seedProject(ctx);
    seedPhase(ctx, makePhase({ status: 'draft', acceptanceCriteria: [] }));
    const noCriteria = await publishUseCase(ctx).execute({ actor: MANAGER, projectId: PROJECT_ID });
    expectErrorCode(noCriteria, 'validation_failed');
    if (!noCriteria.ok) expect(noCriteria.error).toMatchObject({ field: 'acceptanceCriteria' });

    const ctx2 = createTestContext();
    seedProject(ctx2);
    seedPhase(ctx2, makePhase({ status: 'draft', dependsOn: [PHASE_ID_2] }));
    const unknown = await publishUseCase(ctx2).execute({ actor: MANAGER, projectId: PROJECT_ID });
    expectErrorCode(unknown, 'validation_failed');

    const ctx3 = createTestContext();
    seedProject(ctx3);
    seedPhase(ctx3, makePhase({ id: PHASE_ID, status: 'draft', dependsOn: [PHASE_ID_2], order: 0 }));
    seedPhase(ctx3, makePhase({ id: PHASE_ID_2, status: 'draft', dependsOn: [PHASE_ID], order: 1 }));
    const cycle = await publishUseCase(ctx3).execute({ actor: MANAGER, projectId: PROJECT_ID });
    expectErrorCode(cycle, 'validation_failed');
    if (!cycle.ok) {
      expect(cycle.error.message).toContain('cycle');
      expect(cycle.error).toMatchObject({ field: 'dependsOn' });
    }
  });

  it('propagates list, update and audit failures with rollback', async () => {
    const ctx = createTestContext();
    seedDraftPhases(ctx);
    ctx.phases.failNext('listByProject', internalError('db down'));
    expect(await publishUseCase(ctx).execute({ actor: MANAGER, projectId: PROJECT_ID })).toEqual({
      ok: false,
      error: internalError('db down'),
    });

    const ctx2 = createTestContext();
    seedDraftPhases(ctx2);
    ctx2.phases.failNext('update', internalError('update failed'));
    expect(await publishUseCase(ctx2).execute({ actor: MANAGER, projectId: PROJECT_ID })).toEqual({
      ok: false,
      error: internalError('update failed'),
    });
    expect(ctx2.phases.all().every((phase) => phase.status === 'draft')).toBe(true);
    expect(ctx2.audit.entries).toHaveLength(0);
    expect(ctx2.events.all()).toHaveLength(0);

    const ctx3 = createTestContext();
    seedDraftPhases(ctx3);
    ctx3.audit.failNext('append', internalError('audit failed'));
    expect(await publishUseCase(ctx3).execute({ actor: MANAGER, projectId: PROJECT_ID })).toEqual({
      ok: false,
      error: internalError('audit failed'),
    });
    expect(ctx3.phases.all().every((phase) => phase.status === 'draft')).toBe(true);
    expect(ctx3.audit.entries).toHaveLength(0);
    expect(ctx3.events.all()).toHaveLength(0);
  });
});
