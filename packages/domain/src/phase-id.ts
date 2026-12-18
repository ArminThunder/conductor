/**
 * Canonical phase identifiers. P0 is the bootstrap phase; P1–P9 are delivered
 * by phase workers following the phase-worker skill and docs/phases/*.
 */
export const PHASE_IDS = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'] as const;

export type PhaseId = (typeof PHASE_IDS)[number];

const PHASE_ID_SET: ReadonlySet<string> = new Set(PHASE_IDS);

export function isPhaseId(value: string): value is PhaseId {
  return PHASE_ID_SET.has(value);
}
