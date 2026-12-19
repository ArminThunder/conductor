import { expect } from 'vitest';
import type { z } from 'zod';

export const ids = {
  manager: '22222222-2222-4222-8222-222222222222',
  user: '11111111-1111-4111-8111-111111111111',
  project: '33333333-3333-4333-8333-333333333333',
  phase: '44444444-4444-4444-8444-444444444444',
  phaseTwo: '55555555-5555-4555-8555-555555555555',
  subphase: '66666666-6666-4666-8666-666666666666',
  claim: '77777777-7777-4777-8777-777777777777',
  gift: '88888888-8888-4888-8888-888888888888',
  event: '99999999-9999-4999-8999-999999999999',
  ledger: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  source: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
} as const;

export const timestamps = {
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:05:00.000Z',
  leaseExpiresAt: '2026-12-19T11:00:00.000Z',
} as const;

export const validUser = {
  id: ids.user,
  email: 'dev@example.com',
  displayName: 'Dev Example',
  role: 'developer',
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
  version: 1,
} as const;

export const validProject = {
  id: ids.project,
  managerId: ids.manager,
  title: 'Conductor',
  brief: 'A gamified agent project manager.',
  repoUrl: 'https://github.com/ArminThunder/conductor.git',
  visibility: 'public',
  sparksBudget: 100,
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
  version: 1,
} as const;

export const validPhase = {
  id: ids.phase,
  projectId: ids.project,
  title: 'Domain core',
  goal: 'Build the framework-free domain model.',
  slug: 'domain-core',
  status: 'draft',
  dependsOn: [],
  acceptanceCriteria: ['Domain stays framework-free'],
  order: 1,
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
  version: 1,
} as const;

export const validSubphase = {
  id: ids.subphase,
  phaseId: ids.phase,
  title: 'Entities',
  description: 'Implement immutable entities.',
  order: 0,
  completed: false,
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
  version: 1,
} as const;

export const validClaim = {
  id: ids.claim,
  phaseId: ids.phase,
  developerId: ids.user,
  claimedAt: timestamps.createdAt,
  leaseExpiresAt: timestamps.leaseExpiresAt,
  status: 'active',
  version: 1,
} as const;

export const validGift = {
  id: ids.gift,
  senderId: ids.manager,
  recipientId: ids.user,
  projectId: ids.project,
  kind: 'spark_tip',
  message: 'Nice work!',
  sparkCost: 10,
  opened: false,
  createdAt: timestamps.createdAt,
  version: 1,
} as const;

export const validXpLedgerEntry = {
  id: ids.ledger,
  userId: ids.user,
  projectId: ids.project,
  phaseId: ids.phase,
  sourceRuleId: 'phase-approval',
  sourceRuleVersion: 1,
  deltaXp: 50,
  balanceAfter: 50,
  reason: 'Phase approved',
  idempotencyKey: 'xp-phase-1',
  createdAt: timestamps.createdAt,
} as const;

export const validSparkLedgerEntry = {
  id: ids.ledger,
  userId: ids.manager,
  sourceRuleId: 'weekly-allowance',
  sourceRuleVersion: 1,
  deltaSparks: 10,
  balanceAfter: 10,
  reason: 'Weekly allowance',
  idempotencyKey: 'spark-week-1',
  createdAt: timestamps.createdAt,
} as const;

export const validApiError = {
  error: {
    code: 'validation_failed',
    message: 'Invalid request',
    details: [{ path: 'phaseId', message: 'Expected a UUID or ULID' }],
    requestId: 'req_01HZX',
  },
} as const;

export function eventFixture(type: string, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: ids.event,
    type,
    schemaVersion: 1,
    aggregateId: ids.phase,
    occurredAt: timestamps.createdAt,
    payload,
  };
}

export const eventFixtures: readonly Record<string, unknown>[] = [
  eventFixture('project.created', {
    managerId: ids.manager,
    title: 'Conductor',
    visibility: 'public',
  }),
  eventFixture('phase.published', { phaseIds: [ids.phase, ids.phaseTwo] }),
  eventFixture('phase.claimed', {
    phaseId: ids.phase,
    claimId: ids.claim,
    developerId: ids.user,
    leaseExpiresAt: timestamps.leaseExpiresAt,
  }),
  eventFixture('claim.heartbeat_recorded', {
    phaseId: ids.phase,
    claimId: ids.claim,
    developerId: ids.user,
    leaseExpiresAt: timestamps.leaseExpiresAt,
  }),
  eventFixture('phase.started', { phaseId: ids.phase, developerId: ids.user }),
  eventFixture('phase.submitted', {
    phaseId: ids.phase,
    developerId: ids.user,
    summary: 'Implemented P1',
    branch: 'phase/P1-domain-core',
    prUrl: 'https://github.com/ArminThunder/conductor/pull/13',
  }),
  eventFixture('phase.approved', { phaseId: ids.phase, managerId: ids.manager, comment: 'LGTM' }),
  eventFixture('phase.rejected', { phaseId: ids.phase, managerId: ids.manager, reason: 'Missing tests' }),
  eventFixture('phase.blocked', { phaseId: ids.phase, actorId: ids.user, reason: 'Waiting on review' }),
  eventFixture('phase.unblocked', { phaseId: ids.phase, actorId: ids.manager }),
  eventFixture('phase.released', { phaseId: ids.phase, claimId: ids.claim, developerId: ids.user }),
  eventFixture('phase.abandoned', { phaseId: ids.phase, claimId: ids.claim, developerId: ids.user }),
  eventFixture('gift.sent', {
    giftId: ids.gift,
    senderId: ids.manager,
    recipientId: ids.user,
    kind: 'cosmetic',
    sparkCost: 25,
  }),
  eventFixture('xp.awarded', { userId: ids.user, amount: 50, reason: 'Phase approved', sourceId: ids.phase }),
  eventFixture('sparks.transferred', {
    fromUserId: ids.manager,
    toUserId: ids.user,
    amount: 10,
    reason: 'Spark tip',
  }),
];

export function expectParses<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error(`Expected input to parse: ${JSON.stringify(result.error.issues)}`);
  }
  return result.data;
}

export function expectRejects(
  schema: z.ZodType,
  input: unknown,
  expectedPath?: readonly (string | number)[],
): void {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  if (result.success || !expectedPath) return;
  const paths = result.error.issues.map((issue) => issue.path);
  expect(paths).toContainEqual(expectedPath);
}
