# ADR-0009: Gamification ledger, economy and anti-abuse

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P4, P5, P7

## Context

Conductor uses XP, levels, ranks, streaks, Sparks, gifts, achievements, quests, guilds and
leaderboards to make progress engaging. For engineering teams to trust the system, every reward
must be auditable, resistant to farming and collusion, and never a distraction from real work.
Managers receive Sparks to reward developers, but self-dealing, colluding rings or pay-to-win
mechanics would destroy credibility. Users also need a switch (Serious Mode) that removes playful
presentation without hiding their progress or ledger.

## Decision

**XP and levels:**

- Every XP rule is a pure, versioned strategy (`XpRule`) in `@conductor/gamification`. XP is tied
  to verified activity: approvals with test/CI evidence, completing subphases/phases, review
  quality, active agent-minutes (from verified sandbox heartbeats, daily cap), streaks and quests.
  **No XP is ever awarded for lines of code, commit count or prompt count.**
- XP is integer-only (`XpAmount` non-negative safe integers); boosts use rational arithmetic
  (×1.25 with deterministic floor rounding), are non-stackable and capped. Penalties are bounded so
  visible XP never drops below zero.
- `LevelCurve` is a pure, tested function (`levelForXp`, `totalXpForLevel`). Developer ranks are
  Apprentice → Journeyman → Artisan → Master → Grandmaster (ten levels each, mapped to ship skin
  ids); manager ranks are Scout → Captain → Commander → Admiral.
- Streaks use UTC day boundaries. A **Coffee Break** token pauses streak loss without adding XP.
- Caps and anti-abuse policies: daily UTC caps by source, diminishing returns for repeated
  evidence, velocity anomaly flags for human review (never automatic bans), and prevention of
  self-referential approval/claim loops.

**Append-only ledgers:**

- `xp_ledger` and `spark_ledger` are append-only. Each entry records id, user, optional
  project/phase, `sourceRuleId`, `sourceRuleVersion`, delta, `balanceAfter`, reason,
  `idempotencyKey` and timestamp. Entries are never updated or deleted; corrections are
  compensating entries. Uniqueness on `(sourceRuleId, idempotencyKey)` makes event replay
  idempotent. Balances are derived from ledger sums and verified by property tests.
- Every mutation occurs in one unit of work together with its audit log entry and emits domain
  events (`XpAwarded`, `GiftSent`, etc.) for SSE and notifications.

**Sparks, gifts and anti-abuse:**

- Managers receive a weekly Sparks allowance (Monday 00:00 UTC) and on-time approval rewards; no
  overdraft. Every spend/transfer is an append-only ledger entry.
- The gift catalog is versioned data: cosmetic themes, titles, badge frames, ship skins, a
  non-stackable 24-hour XP boost (×1.25), a Coffee Break streak-pause token and a Spark tip.
- `GiftService.sendGift` validates balance, catalog limits, recipient role, sanitized message and
  daily sender/recipient caps inside a transaction; recipient opening applies the entitlement
  idempotently.
- `CollusionGuard` rejects self-gifting and gifting between accounts that share recent
  project/team/device/IP signals or are recently created in suspicious patterns, enforces daily
  caps and flags rings for review. Signal details are never exposed to the sender.
- Achievements, quests (Gemini-generated with deterministic fallback), guilds and seasonal
  leaderboards derive from domain events. Leaderboards rank verified XP/approvals with
  deterministic tie-breakers (earlier achievement time, then userId), seasons snapshot and reset
  seasonal ranking without ever deleting ledger history. No raw LOC metrics.
- Public verified profiles are opt-in and expose only public facts (completed phases, evidence
  summary, XP/rank); manager reputation has a bounded, explained breakdown.

## Consequences

### Positive

- Every reward is reproducible from immutable entries and defensible in audits.
- Idempotency and property tests prevent double awards and negative balances under concurrency.
- Anti-abuse rules are centralized, testable policies rather than scattered UI checks.
- Serious Mode and i18n keep the gamification layer from obstructing professional use.

### Negative / costs

- Append-only storage grows; pagination, indexing and seasonal snapshots need care.
- XP tuning and anti-abuse thresholds require product iteration and versioned rules.
- Collusion detection relies on signals that must be handled privacy-sensitively (hashed/derived,
  never leaked).

## Alternatives considered

- **Mutable counters for XP/Sparks** — simpler, but impossible to audit or correct safely.
- **Floating-point XP or boosts** — rounding drift and inconsistent balances; rejected in favor
  of integer/rational math.
- **Awarding XP for commits/LOC** — rewards noise and encourages farming; explicitly rejected.
- **Purchasing Sparks or XP with money** — pay-to-win; excluded from the product.
- **Blockchain ledger** — unnecessary complexity and cost for a single-operator audit trail.

## Compliance and verification

- Unit tests for every XP rule, cap, penalty, level/rank boundary, streak and Coffee Break.
- `fast-check` property tests: balances equal ledger sums, never negative, level curve monotonic
  and inverse bounds, caps hold over arbitrary sequences, leaderboard ordering deterministic.
- Integration tests on D1 and Postgres: duplicate event processing awards once, concurrent gift
  sends cannot overspend, season rollover preserves ledger, weekly allowance granted once.
- Privacy/security tests: collusion signals never returned; developers cannot send gifts or modify
  ledgers; users only read their own ledger/inbox.

## Links

- [`docs/phases/P4-gamification.md`](../phases/P4-gamification.md)
- [ADR-0004](0004-persistence-drizzle-d1-postgres.md)
- [ADR-0011](0011-design-system-motion-accessibility.md)
