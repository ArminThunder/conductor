import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addSparks,
  addXp,
  MAX_SAFE_INTEGER,
  subtractSparks,
  subtractXp,
  type SparkAmount,
  type XpAmount,
} from '../src/index';

const amountArb = fc.integer({ min: 0, max: MAX_SAFE_INTEGER });

describe('XP and Spark arithmetic properties', () => {
  it('never produces negative XP, keeps sums exact and rejects overflow', async () => {
    await fc.assert(
      fc.property(amountArb, amountArb, (a, b) => {
        const left = a as XpAmount;
        const right = b as XpAmount;
        const sum = addXp(left, right);
        if (a > MAX_SAFE_INTEGER - b) {
          expect(sum.ok).toBe(false);
        } else if (sum.ok) {
          expect(sum.value).toBe(a + b);
          expect(sum.value).toBeGreaterThanOrEqual(0);
        }
        const difference = subtractXp(left, right);
        if (b > a) {
          expect(difference.ok).toBe(false);
        } else if (difference.ok) {
          expect(difference.value).toBe(a - b);
          expect(difference.value).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('never produces negative Sparks, keeps sums exact and rejects overflow', async () => {
    await fc.assert(
      fc.property(amountArb, amountArb, (a, b) => {
        const left = a as SparkAmount;
        const right = b as SparkAmount;
        const sum = addSparks(left, right);
        if (a > MAX_SAFE_INTEGER - b) {
          expect(sum.ok).toBe(false);
        } else if (sum.ok) {
          expect(sum.value).toBe(a + b);
          expect(sum.value).toBeGreaterThanOrEqual(0);
        }
        const difference = subtractSparks(left, right);
        if (b > a) {
          expect(difference.ok).toBe(false);
        } else if (difference.ok) {
          expect(difference.value).toBe(a - b);
          expect(difference.value).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 500 },
    );
  });
});
