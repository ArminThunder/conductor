import { describe, expect, it } from 'vitest';

import {
  createClaim,
  createGift,
  createPhase,
  createProject,
  createSparkLedgerEntry,
  createSubphase,
  createUser,
  createXpLedgerEntry,
  withClaimClosed,
  withClaimHeartbeat,
  withPhaseStatus,
  withSubphaseCompletion,
  type Claim,
  type Phase,
  type Project,
  type Subphase,
  type User,
} from '../src/index';

const NOW = '2026-12-19T10:00:00.000Z';
const LATER = '2026-12-19T11:00:00.000Z';
const LEASE = '2026-12-19T10:30:00.000Z';

function entityId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const USER_ID = entityId(1);
const MANAGER_ID = entityId(2);
const PROJECT_ID = entityId(3);
const PHASE_ID = entityId(4);
const SUBPHASE_ID = entityId(5);
const CLAIM_ID = entityId(6);
const GIFT_ID = entityId(7);
const LEDGER_ID = entityId(8);

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(`Expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function makeUser(): User {
  return unwrap(
    createUser({ id: USER_ID, email: 'dev@example.com', displayName: 'Dev', role: 'developer', now: NOW }),
  );
}

function makeProject(): Project {
  return unwrap(
    createProject({
      id: PROJECT_ID,
      managerId: MANAGER_ID,
      title: 'Conductor',
      brief: 'Brief',
      repoUrl: 'https://github.com/example/repo.git',
      visibility: 'public',
      sparksBudget: 100,
      now: NOW,
    }),
  );
}

function makePhase(): Phase {
  return unwrap(
    createPhase({
      id: PHASE_ID,
      projectId: PROJECT_ID,
      title: 'Phase one',
      goal: 'Deliver',
      slug: 'phase-one',
      now: NOW,
    }),
  );
}

function makeSubphase(): Subphase {
  return unwrap(
    createSubphase({
      id: SUBPHASE_ID,
      phaseId: PHASE_ID,
      title: 'Part one',
      description: 'Details',
      order: 1,
      now: NOW,
    }),
  );
}

function makeClaim(): Claim {
  return unwrap(
    createClaim({
      id: CLAIM_ID,
      phaseId: PHASE_ID,
      developerId: USER_ID,
      claimedAt: NOW,
      leaseExpiresAt: LEASE,
    }),
  );
}

describe('user entity', () => {
  it('creates an immutable user', () => {
    const user = makeUser();
    expect(user).toEqual({
      id: USER_ID,
      email: 'dev@example.com',
      displayName: 'Dev',
      role: 'developer',
      createdAt: NOW,
      updatedAt: NOW,
      version: 1,
    });
    expect(Object.isFrozen(user)).toBe(true);
  });

  it('normalizes email and trims display name', () => {
    const result = createUser({
      id: USER_ID,
      email: '  Manager@Example.COM ',
      displayName: '  Boss  ',
      role: 'manager',
      now: NOW,
    });
    expect(result.ok && result.value.email).toBe('manager@example.com');
    expect(result.ok && result.value.displayName).toBe('Boss');
  });

  it('rejects invalid fields', () => {
    const base = { id: USER_ID, email: 'dev@example.com', displayName: 'Dev', role: 'developer', now: NOW };
    expect(createUser({ ...base, id: 'bad' }).ok).toBe(false);
    expect(createUser({ ...base, email: 'bad' }).ok).toBe(false);
    expect(createUser({ ...base, displayName: '' }).ok).toBe(false);
    expect(createUser({ ...base, role: 'admin' }).ok).toBe(false);
    expect(createUser({ ...base, now: 'bad' }).ok).toBe(false);
  });
});

describe('project entity', () => {
  it('creates an immutable project', () => {
    const project = makeProject();
    expect(project).toEqual({
      id: PROJECT_ID,
      managerId: MANAGER_ID,
      title: 'Conductor',
      brief: 'Brief',
      repoUrl: 'https://github.com/example/repo.git',
      visibility: 'public',
      sparksBudget: 100,
      createdAt: NOW,
      updatedAt: NOW,
      version: 1,
    });
    expect(Object.isFrozen(project)).toBe(true);
    expect('now' in project).toBe(false);
  });

  it('accepts ssh and git URL formats', () => {
    const base = {
      id: PROJECT_ID,
      managerId: MANAGER_ID,
      title: 'Conductor',
      brief: 'Brief',
      visibility: 'invite_only',
      sparksBudget: 0,
      now: NOW,
    };
    expect(createProject({ ...base, repoUrl: 'ssh://git@example.com/repo.git' }).ok).toBe(true);
    expect(createProject({ ...base, repoUrl: 'git@example.com:org/repo.git' }).ok).toBe(true);
  });

  it('rejects invalid fields and repository URLs', () => {
    const base = {
      id: PROJECT_ID,
      managerId: MANAGER_ID,
      title: 'Conductor',
      brief: 'Brief',
      repoUrl: 'https://github.com/example/repo.git',
      visibility: 'public',
      sparksBudget: 100,
      now: NOW,
    };
    expect(createProject({ ...base, id: 'bad' }).ok).toBe(false);
    expect(createProject({ ...base, managerId: 'bad' }).ok).toBe(false);
    expect(createProject({ ...base, visibility: 'secret' }).ok).toBe(false);
    expect(createProject({ ...base, title: '' }).ok).toBe(false);
    expect(createProject({ ...base, brief: '' }).ok).toBe(false);
    expect(createProject({ ...base, repoUrl: '' }).ok).toBe(false);
    expect(createProject({ ...base, repoUrl: 'file:///tmp/repo' }).ok).toBe(false);
    expect(createProject({ ...base, sparksBudget: -1 }).ok).toBe(false);
    expect(createProject({ ...base, now: 'bad' }).ok).toBe(false);
  });
});

describe('phase entity', () => {
  it('creates a phase with defaults', () => {
    const phase = makePhase();
    expect(phase).toEqual({
      id: PHASE_ID,
      projectId: PROJECT_ID,
      title: 'Phase one',
      goal: 'Deliver',
      slug: 'phase-one',
      status: 'draft',
      dependsOn: [],
      acceptanceCriteria: [],
      order: 0,
      createdAt: NOW,
      updatedAt: NOW,
      version: 1,
    });
    expect(Object.isFrozen(phase)).toBe(true);
    expect(Object.isFrozen(phase.dependsOn)).toBe(true);
    expect(Object.isFrozen(phase.acceptanceCriteria)).toBe(true);
  });

  it('creates a phase with explicit planning fields', () => {
    const dependency = entityId(99);
    const result = createPhase({
      id: PHASE_ID,
      projectId: PROJECT_ID,
      title: '  Phase two  ',
      goal: 'Ship it',
      slug: 'phase-two',
      status: 'published',
      dependsOn: [dependency],
      acceptanceCriteria: ['  Tests pass  '],
      order: 3,
      now: NOW,
    });
    const phase = unwrap(result);
    expect(phase.title).toBe('Phase two');
    expect(phase.status).toBe('published');
    expect(phase.dependsOn).toEqual([dependency]);
    expect(phase.acceptanceCriteria).toEqual(['Tests pass']);
    expect(phase.order).toBe(3);
  });

  it('rejects invalid identity and copy', () => {
    const base = { id: PHASE_ID, projectId: PROJECT_ID, title: 'T', goal: 'G', slug: 'slug', now: NOW };
    expect(createPhase({ ...base, id: 'bad' }).ok).toBe(false);
    expect(createPhase({ ...base, projectId: 'bad' }).ok).toBe(false);
    expect(createPhase({ ...base, title: '' }).ok).toBe(false);
    expect(createPhase({ ...base, goal: '' }).ok).toBe(false);
    expect(createPhase({ ...base, slug: 'Bad_Slug' }).ok).toBe(false);
  });

  it('rejects invalid dependencies', () => {
    const base = { id: PHASE_ID, projectId: PROJECT_ID, title: 'T', goal: 'G', slug: 'slug', now: NOW };
    const many = Array.from({ length: 51 }, (_, index) => entityId(index + 20));
    expect(createPhase({ ...base, dependsOn: many }).ok).toBe(false);
    expect(createPhase({ ...base, dependsOn: ['bad'] }).ok).toBe(false);
    expect(createPhase({ ...base, dependsOn: [PHASE_ID] }).ok).toBe(false);
    const dependency = entityId(77);
    expect(createPhase({ ...base, dependsOn: [dependency, dependency] }).ok).toBe(false);
  });

  it('rejects invalid acceptance criteria, order, status and time', () => {
    const base = { id: PHASE_ID, projectId: PROJECT_ID, title: 'T', goal: 'G', slug: 'slug', now: NOW };
    const manyCriteria = Array.from({ length: 51 }, () => 'criterion');
    expect(createPhase({ ...base, acceptanceCriteria: manyCriteria }).ok).toBe(false);
    expect(createPhase({ ...base, acceptanceCriteria: [''] }).ok).toBe(false);
    expect(createPhase({ ...base, acceptanceCriteria: ['x'.repeat(501)] }).ok).toBe(false);
    expect(createPhase({ ...base, order: -1 }).ok).toBe(false);
    expect(createPhase({ ...base, status: 'unknown' }).ok).toBe(false);
    expect(createPhase({ ...base, now: 'bad' }).ok).toBe(false);
  });

  it('updates status immutably', () => {
    const phase = makePhase();
    expect(withPhaseStatus(phase, 'published', 'bad').ok).toBe(false);
    const updated = unwrap(withPhaseStatus(phase, 'published', LATER));
    expect(updated.status).toBe('published');
    expect(updated.updatedAt).toBe(LATER);
    expect(updated.version).toBe(2);
    expect(phase.status).toBe('draft');
    expect(phase.version).toBe(1);
    expect(Object.isFrozen(updated)).toBe(true);
  });
});

describe('subphase entity', () => {
  it('creates a subphase with defaults and overrides', () => {
    const subphase = makeSubphase();
    expect(subphase.completed).toBe(false);
    expect(subphase.version).toBe(1);
    expect(Object.isFrozen(subphase)).toBe(true);
    const completed = unwrap(
      createSubphase({
        id: SUBPHASE_ID,
        phaseId: PHASE_ID,
        title: 'Part',
        description: '',
        order: 0,
        completed: true,
        now: NOW,
      }),
    );
    expect(completed.completed).toBe(true);
  });

  it('rejects invalid subphase fields', () => {
    const base = {
      id: SUBPHASE_ID,
      phaseId: PHASE_ID,
      title: 'Part',
      description: 'Details',
      order: 1,
      now: NOW,
    };
    expect(createSubphase({ ...base, id: 'bad' }).ok).toBe(false);
    expect(createSubphase({ ...base, phaseId: 'bad' }).ok).toBe(false);
    expect(createSubphase({ ...base, title: '' }).ok).toBe(false);
    expect(createSubphase({ ...base, description: 'x'.repeat(2001) }).ok).toBe(false);
    expect(createSubphase({ ...base, order: -1 }).ok).toBe(false);
    expect(createSubphase({ ...base, now: 'bad' }).ok).toBe(false);
  });

  it('toggles completion immutably', () => {
    const subphase = makeSubphase();
    expect(withSubphaseCompletion(subphase, true, 'bad').ok).toBe(false);
    const updated = unwrap(withSubphaseCompletion(subphase, true, LATER));
    expect(updated.completed).toBe(true);
    expect(updated.updatedAt).toBe(LATER);
    expect(updated.version).toBe(2);
    expect(subphase.completed).toBe(false);
    expect(Object.isFrozen(updated)).toBe(true);
  });
});

describe('claim entity', () => {
  it('creates an active claim', () => {
    const claim = makeClaim();
    expect(claim).toEqual({
      id: CLAIM_ID,
      phaseId: PHASE_ID,
      developerId: USER_ID,
      claimedAt: NOW,
      leaseExpiresAt: LEASE,
      status: 'active',
      version: 1,
    });
    expect(Object.isFrozen(claim)).toBe(true);
  });

  it('rejects invalid claim fields and lease windows', () => {
    const base = {
      id: CLAIM_ID,
      phaseId: PHASE_ID,
      developerId: USER_ID,
      claimedAt: NOW,
      leaseExpiresAt: LEASE,
    };
    expect(createClaim({ ...base, id: 'bad' }).ok).toBe(false);
    expect(createClaim({ ...base, phaseId: 'bad' }).ok).toBe(false);
    expect(createClaim({ ...base, developerId: 'bad' }).ok).toBe(false);
    expect(createClaim({ ...base, claimedAt: 'bad' }).ok).toBe(false);
    expect(createClaim({ ...base, leaseExpiresAt: 'bad' }).ok).toBe(false);
    expect(createClaim({ ...base, leaseExpiresAt: NOW }).ok).toBe(false);
    expect(createClaim({ ...base, leaseExpiresAt: '2026-12-19T09:00:00.000Z' }).ok).toBe(false);
  });

  it('records heartbeats on active claims', () => {
    const claim = makeClaim();
    const nextExpiry = '2026-12-19T10:45:00.000Z';
    const updated = unwrap(withClaimHeartbeat(claim, '2026-12-19T10:15:00.000Z', nextExpiry));
    expect(updated.lastHeartbeatAt).toBe('2026-12-19T10:15:00.000Z');
    expect(updated.leaseExpiresAt).toBe(nextExpiry);
    expect(updated.version).toBe(2);
    expect(claim.leaseExpiresAt).toBe(LEASE);
    expect(Object.isFrozen(updated)).toBe(true);
  });

  it('rejects invalid heartbeats', () => {
    const claim = makeClaim();
    const closed = unwrap(withClaimClosed(claim, 'released', LATER));
    expect(withClaimHeartbeat(closed, LATER, '2026-12-19T12:00:00.000Z').ok).toBe(false);
    expect(withClaimHeartbeat(claim, 'bad', '2026-12-19T12:00:00.000Z').ok).toBe(false);
    expect(withClaimHeartbeat(claim, LATER, 'bad').ok).toBe(false);
    expect(withClaimHeartbeat(claim, LATER, LATER).ok).toBe(false);
  });

  it('closes active claims immutably', () => {
    const claim = makeClaim();
    expect(withClaimClosed(claim, 'released', 'bad').ok).toBe(false);
    const released = unwrap(withClaimClosed(claim, 'released', LATER));
    expect(released.status).toBe('released');
    expect(released.releasedAt).toBe(LATER);
    expect(released.version).toBe(2);
    expect(claim.status).toBe('active');
    expect(Object.isFrozen(released)).toBe(true);
    const expired = unwrap(withClaimClosed(makeClaim(), 'expired', LATER));
    expect(expired.status).toBe('expired');
    const completed = unwrap(withClaimClosed(makeClaim(), 'completed', LATER));
    expect(completed.status).toBe('completed');
    expect(withClaimClosed(released, 'completed', LATER).ok).toBe(false);
  });
});

describe('gift entity', () => {
  const base = {
    id: GIFT_ID,
    senderId: USER_ID,
    recipientId: MANAGER_ID,
    kind: 'cosmetic',
    sparkCost: 10,
    now: NOW,
  };

  it('creates a gift with defaults', () => {
    const gift = unwrap(createGift(base));
    expect(gift).toEqual({
      id: GIFT_ID,
      senderId: USER_ID,
      recipientId: MANAGER_ID,
      kind: 'cosmetic',
      message: '',
      sparkCost: 10,
      opened: false,
      createdAt: NOW,
      version: 1,
    });
    expect('projectId' in gift).toBe(false);
    expect('openedAt' in gift).toBe(false);
    expect(Object.isFrozen(gift)).toBe(true);
  });

  it('creates a gift with all optional fields', () => {
    const gift = unwrap(
      createGift({
        ...base,
        projectId: PROJECT_ID,
        kind: 'spark_tip',
        message: '  Thanks  ',
        opened: true,
        openedAt: LATER,
      }),
    );
    expect(gift.projectId).toBe(PROJECT_ID);
    expect(gift.kind).toBe('spark_tip');
    expect(gift.message).toBe('Thanks');
    expect(gift.opened).toBe(true);
    expect(gift.openedAt).toBe(LATER);
    expect(unwrap(createGift({ ...base, kind: 'xp_boost' })).kind).toBe('xp_boost');
    expect(unwrap(createGift({ ...base, kind: 'coffee_break' })).kind).toBe('coffee_break');
  });

  it('rejects invalid gifts', () => {
    expect(createGift({ ...base, id: 'bad' }).ok).toBe(false);
    expect(createGift({ ...base, senderId: 'bad' }).ok).toBe(false);
    expect(createGift({ ...base, recipientId: 'bad' }).ok).toBe(false);
    expect(createGift({ ...base, recipientId: USER_ID }).ok).toBe(false);
    expect(createGift({ ...base, projectId: 'bad' }).ok).toBe(false);
    expect(createGift({ ...base, kind: 'unknown' }).ok).toBe(false);
    expect(createGift({ ...base, message: 'x'.repeat(281) }).ok).toBe(false);
    expect(createGift({ ...base, sparkCost: 0 }).ok).toBe(false);
    expect(createGift({ ...base, sparkCost: 1.5 }).ok).toBe(false);
    expect(createGift({ ...base, now: 'bad' }).ok).toBe(false);
    expect(createGift({ ...base, openedAt: 'bad' }).ok).toBe(false);
  });
});

describe('ledger entries', () => {
  const base = {
    id: LEDGER_ID,
    userId: USER_ID,
    sourceRuleId: 'phase.approved',
    sourceRuleVersion: 1,
    reason: 'Phase approved',
    idempotencyKey: 'approve:P1',
    createdAt: NOW,
  };

  it('creates immutable XP ledger entries', () => {
    const entry = unwrap(createXpLedgerEntry({ ...base, deltaXp: 50, balanceAfter: 50 }));
    expect(entry).toEqual({
      ...base,
      deltaXp: 50,
      balanceAfter: 50,
    });
    expect(Object.isFrozen(entry)).toBe(true);
    expect('projectId' in entry).toBe(false);
    const negative = unwrap(
      createXpLedgerEntry({
        ...base,
        projectId: PROJECT_ID,
        phaseId: PHASE_ID,
        deltaXp: -10,
        balanceAfter: 40,
      }),
    );
    expect(negative.projectId).toBe(PROJECT_ID);
    expect(negative.phaseId).toBe(PHASE_ID);
    expect(negative.deltaXp).toBe(-10);
  });

  it('creates immutable Spark ledger entries', () => {
    const entry = unwrap(createSparkLedgerEntry({ ...base, deltaSparks: 25, balanceAfter: 25 }));
    expect(entry.deltaSparks).toBe(25);
    expect(entry.balanceAfter).toBe(25);
    expect(Object.isFrozen(entry)).toBe(true);
    expect('phaseId' in entry).toBe(false);
    const withRefs = unwrap(
      createSparkLedgerEntry({
        ...base,
        projectId: PROJECT_ID,
        phaseId: PHASE_ID,
        deltaSparks: -5,
        balanceAfter: 20,
      }),
    );
    expect(withRefs.projectId).toBe(PROJECT_ID);
    expect(entry).not.toHaveProperty('projectId');
  });

  it('rejects invalid shared ledger fields', () => {
    expect(createXpLedgerEntry({ ...base, id: 'bad', deltaXp: 1, balanceAfter: 1 }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, userId: 'bad', deltaXp: 1, balanceAfter: 1 }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, projectId: 'bad', deltaXp: 1, balanceAfter: 1 }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, phaseId: 'bad', deltaXp: 1, balanceAfter: 1 }).ok).toBe(false);
    const amount = { deltaXp: 1, balanceAfter: 1 };
    expect(createXpLedgerEntry({ ...base, ...amount, sourceRuleId: '' }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, ...amount, sourceRuleVersion: 0 }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, ...amount, sourceRuleVersion: 1.5 }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, ...amount, reason: '' }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, ...amount, idempotencyKey: '' }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, ...amount, createdAt: 'bad' }).ok).toBe(false);
  });

  it('rejects invalid XP deltas and balances', () => {
    expect(createXpLedgerEntry({ ...base, deltaXp: 1.5, balanceAfter: 1 }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, deltaXp: 1, balanceAfter: -1 }).ok).toBe(false);
    expect(createXpLedgerEntry({ ...base, deltaXp: 1, balanceAfter: 1.5 }).ok).toBe(false);
  });

  it('rejects invalid Spark base fields, deltas and balances', () => {
    expect(createSparkLedgerEntry({ ...base, userId: 'bad', deltaSparks: 1, balanceAfter: 1 }).ok).toBe(
      false,
    );
    expect(createSparkLedgerEntry({ ...base, deltaSparks: 1.5, balanceAfter: 1 }).ok).toBe(false);
    expect(createSparkLedgerEntry({ ...base, deltaSparks: 1, balanceAfter: -1 }).ok).toBe(false);
    expect(createSparkLedgerEntry({ ...base, deltaSparks: 1, balanceAfter: 1.5 }).ok).toBe(false);
  });
});
