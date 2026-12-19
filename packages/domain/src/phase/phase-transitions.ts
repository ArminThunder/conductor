import type { PhaseStatus } from '../value-objects/phase-status';

export const PHASE_COMMANDS = [
  'Publish',
  'Claim',
  'Start',
  'Submit',
  'Approve',
  'Reject',
  'Block',
  'Unblock',
  'Release',
  'Abandon',
] as const;

export type PhaseCommand = (typeof PHASE_COMMANDS)[number];

type TransitionRow = Readonly<Partial<Record<PhaseCommand, PhaseStatus>>>;

export type PhaseTransitionTable = Readonly<Record<PhaseStatus, TransitionRow>>;

export const PHASE_TRANSITIONS: PhaseTransitionTable = Object.freeze({
  draft: Object.freeze({ Publish: 'published' }),
  published: Object.freeze({ Claim: 'claimed' }),
  claimed: Object.freeze({ Start: 'in_progress', Release: 'abandoned', Abandon: 'abandoned' }),
  in_progress: Object.freeze({
    Submit: 'in_review',
    Block: 'blocked',
    Release: 'abandoned',
    Abandon: 'abandoned',
  }),
  in_review: Object.freeze({ Approve: 'done', Reject: 'in_progress' }),
  done: Object.freeze({}),
  blocked: Object.freeze({ Unblock: 'in_progress', Release: 'abandoned', Abandon: 'abandoned' }),
  abandoned: Object.freeze({ Claim: 'claimed' }),
});

export function nextPhaseStatus(status: PhaseStatus, command: PhaseCommand): PhaseStatus | undefined {
  return PHASE_TRANSITIONS[status][command];
}
