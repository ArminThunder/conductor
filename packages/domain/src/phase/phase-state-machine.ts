import { invalidTransitionError, type InvalidTransitionError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import type { PhaseStatus } from '../value-objects/phase-status';
import { nextPhaseStatus, type PhaseCommand } from './phase-transitions';

export interface PhaseState {
  readonly status: PhaseStatus;
}

export class PhaseStateMachine {
  transition(state: PhaseState, command: PhaseCommand): Result<PhaseState, InvalidTransitionError> {
    const next = nextPhaseStatus(state.status, command);
    if (next === undefined) {
      return err(invalidTransitionError(state.status, command));
    }
    return ok(Object.freeze({ status: next }));
  }
}
