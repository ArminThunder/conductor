import { describe, expect, it } from 'vitest';

import { isPhaseId, PHASE_IDS } from '../src/index';

describe('phase identifiers', () => {
  it('lists the ten bootstrap-to-launch phases in order', () => {
    expect(PHASE_IDS).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']);
  });

  it('accepts known phase identifiers', () => {
    expect(isPhaseId('P0')).toBe(true);
    expect(isPhaseId('P9')).toBe(true);
  });

  it('rejects unknown phase identifiers', () => {
    expect(isPhaseId('P10')).toBe(false);
    expect(isPhaseId('p1')).toBe(false);
    expect(isPhaseId('')).toBe(false);
  });
});
