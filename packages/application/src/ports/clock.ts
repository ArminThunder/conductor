/** Deterministic time source; application/domain code never calls `new Date()` directly. */
export interface ClockPort {
  now(): Date;
}
