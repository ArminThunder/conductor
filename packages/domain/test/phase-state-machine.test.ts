import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  nextPhaseStatus,
  PHASE_COMMANDS,
  PHASE_STATUSES,
  PHASE_TRANSITIONS,
  PhaseStateMachine,
  type PhaseCommand,
  type PhaseStatus,
} from '../src/index';

const EXPECTED: Readonly<Record<PhaseStatus, Partial<Record<PhaseCommand, PhaseStatus>>>> = {
  draft: { Publish: 'published' },
  published: { Claim: 'claimed' },
  claimed: { Start: 'in_progress', Release: 'abandoned', Abandon: 'abandoned' },
  in_progress: {
    Submit: 'in_review',
    Block: 'blocked',
    Release: 'abandoned',
    Abandon: 'abandoned',
  },
  in_review: { Approve: 'done', Reject: 'in_progress' },
  done: {},
  blocked: { Unblock: 'in_progress', Release: 'abandoned', Abandon: 'abandoned' },
  abandoned: { Claim: 'claimed' },
};

describe('phase transition table', () => {
  it('lists every command and matches the lifecycle data table', () => {
    expect(PHASE_COMMANDS).toHaveLength(10);
    expect(PHASE_TRANSITIONS).toEqual(EXPECTED);
    expect(Object.isFrozen(PHASE_TRANSITIONS)).toBe(true);
  });

  it('covers the exhaustive state x command matrix', () => {
    const machine = new PhaseStateMachine();
    for (const status of PHASE_STATUSES) {
      for (const command of PHASE_COMMANDS) {
        const expected = EXPECTED[status][command];
        expect(nextPhaseStatus(status, command)).toBe(expected);
        const result = machine.transition({ status }, command);
        if (expected === undefined) {
          expect(result).toEqual({
            ok: false,
            error: {
              code: 'invalid_transition',
              message: `Cannot ${command} a phase in ${status} state`,
              from: status,
              command,
            },
          });
        } else {
          expect(result).toEqual({ ok: true, value: { status: expected } });
          if (result.ok) expect(Object.isFrozen(result.value)).toBe(true);
        }
      }
    }
  });

  it('never mutates the source state object', () => {
    const machine = new PhaseStateMachine();
    const state = { status: 'draft' as const };
    machine.transition(state, 'Publish');
    expect(state).toEqual({ status: 'draft' });
  });

  it('property: transitions always return a valid status or invalid transition error', async () => {
    const machine = new PhaseStateMachine();
    await fc.assert(
      fc.property(
        fc.constantFrom(...PHASE_STATUSES),
        fc.constantFrom(...PHASE_COMMANDS),
        (status, command) => {
          const result = machine.transition({ status }, command);
          if (result.ok) {
            expect(PHASE_STATUSES).toContain(result.value.status);
          } else {
            expect(result.error.code).toBe('invalid_transition');
            expect(result.error.from).toBe(status);
            expect(result.error.command).toBe(command);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
