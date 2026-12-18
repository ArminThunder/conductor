---
id: P4
title: Gamification engine
slug: gamification
depends_on: [P1, P2]
---

# P4 — Gamification engine

## Goal

Implement the engaging-but-auditable economy: strategy-based XP rules tied to verified developer activity, a pure level/rank curve, streaks and anti-abuse caps; an append-only XP and Sparks ledger; Sparks allowances, a gift catalog with collusion guards; achievements, guilds, weekly quests and leaderboards; manager reputation and verified-work profiles. Every XP and Spark change is an immutable ledger entry.

## Dependencies

- Blocked by P1 (domain/application/ports and testing fakes) and P2 (persistence, auth, events and API wiring). Uses `QuestGenerator` contract from P3.4 for weekly quests.

## Subphases

### P4.1 XP strategies, level curve, ranks, streaks and append-only ledger

**Goal.** Express every XP rule as a pure, tunable `XpRule` strategy and make XP math, caps, penalties and leveling deterministic and testable.

**Files/packages touched**

- `packages/gamification/src/xp/` (`xp-rule.ts`, `xp-context.ts`, `xp-rule-registry.ts`, `rules/*.ts`, `xp-engine.ts`)
- `packages/gamification/src/progression/` (`level-curve.ts`, `developer-ranks.ts`, `manager-ranks.ts`, `streaks.ts`, `rewards.ts`)
- `packages/gamification/src/anti-abuse/` (`caps.ts`, `daily-limit-policy.ts`, `suspicious-activity.ts`)
- `packages/gamification/src/ledger/` (`xp-ledger.ts`, `spark-ledger.ts`, `ledger-entry.ts`)
- `packages/gamification/test/` (unit + `fast-check` property tests)

**Interfaces to create**

- `XpRule` (Strategy): `{ id, version, appliesTo(event, context): boolean; calculate(event, context): XpDelta }`; pure and synchronous, named rules in a registry (`xp-rule-registry.ts`) so tuning never edits the engine.
- Verified-earning events and rules (initial values approved via ADR, all configurable constants):
  - Active agent-minutes: awarded from verified sandbox heartbeats with a daily cap.
  - Subphase completed with passing tests.
  - CI green on the first attempt after submission.
  - Test coverage maintained or improved (relative delta; no reward for raw count alone).
  - Manager approval of a phase.
  - Streak continuation (daily activity) and milestone bonuses.
  - Code-review quality score (when review data is available).
  - No rule may award XP for lines of code, commit count or prompt count.
- Penalties (negative `XpDelta`, bounded so total spendable/visible XP never goes below zero per ledger policy): abandoned claims, expired leases and reverted work. Failed/rejected review does not create farmable loops.
- `XpContext`: verified evidence snapshot (agent-minutes, test summary, CI status, coverage delta, approval facts, timestamps, projectId, phaseId, userId, idempotencyKey). Missing/unverifiable evidence means no award.
- `XpEngine`: `evaluate(events, context): XpAward[]` — deterministic, idempotent by event/idempotency key, applies daily caps/anti-abuse policies across rules, returns ledger entries to append in the same unit of work.
- Integer-only accounting: `XpAmount` as safe non-negative integers; boosts use rational arithmetic (e.g., 125/100) with deterministic floor rounding; no floating point accumulation.
- `LevelCurve`: pure `levelForXp(totalXp): { level, currentLevelXp, nextLevelXp, progress }` with a fixed tested curve; `totalXpForLevel(level)` inverse used by tests/UI.
- Ranks: developer ranks `Apprentice → Journeyman → Artisan → Master → Grandmaster`, each spanning 10 levels and mapped to a 3D ship skin id; manager ranks `Scout → Captain → Commander → Admiral`. Pure functions map level → rank and unlocked cosmetic ids.
- `StreakService`: daily UTC activity streak calculation; **Coffee Break** token pauses streak loss for its duration without adding XP; timezone-independent UTC day boundaries.
- Anti-abuse: per-day XP caps by source, diminishing returns for repeated identical evidence, velocity anomaly flags (for review, not automatic bans), blocking self-referential approval/claim loops, and ledger-only corrections (no edits/deletes).
- Ledger contracts: `XpLedgerEntry { id, userId, projectId?, phaseId?, sourceRuleId, sourceRuleVersion, deltaXp, balanceAfter, reason, idempotencyKey, createdAt }`; `SparkLedgerEntry` analogous; append-only repository ports and aggregate balance query. Ledger entries are never updated or deleted; corrections are compensating entries.

**Tasks**

1. Implement each rule as its own small file returning `XpDelta` with a documented rationale/version, plus rule registry wiring.
2. Implement deterministic XP evaluation pipeline: validate evidence → apply rules → apply daily caps/anti-abuse → append ledger entries atomically through `UnitOfWorkPort`.
3. Implement level curve, rank tables, ship-skin mapping and streak calculator as pure functions with named constants.
4. Implement anti-abuse policies with explicit reason codes and daily UTC caps; write tests proving no XP for LOC/commit/prompt counts.
5. Add append-only ledger repositories/ports with idempotency uniqueness on `(sourceRuleId, idempotencyKey)`; add Postgres/D1 migrations for `xp_ledger`/`spark_ledger` append-only constraints and query indexes.
6. Add `fast-check` property tests for XP arithmetic, caps, level curve monotonicity/inverse bounds, rounding, streak/UTC boundary behavior and ledger balance invariants.

**Tests required**

- Unit: every XP rule (award, no-award when unverified, cap reached, penalty floor, idempotent replay), rank mapping boundaries, level boundaries, streak with Coffee Break.
- Property (`fast-check`): total XP never negative after penalties/caps; balance equals sum of ledger entries; level curve monotonic and `totalXpForLevel(level)` round-trips; boost multiplier never exceeds ×1.25 and never stacks; daily caps hold over arbitrary event sequences.
- Ledger: concurrent duplicate idempotency keys create exactly one entry on D1/Postgres; no update/delete methods exist.
- Anti-abuse: self-approval, repeated same evidence, reverted completion and anomalous burst scenarios produce capped/zero/review-flagged outcomes.

**Definition of done**

- [ ] All XP rules, caps, penalties, level curve, ranks, streaks and anti-abuse policies are pure, tested and documented.
- [ ] Append-only XP and Spark ledger persistence passes contract and idempotency tests on both DB adapters.
- [ ] No XP path rewards raw lines of code; all changes flow through ledger entries.

### P4.2 Sparks economy, gifts, collusion guards, achievements, quests, leaderboards and guilds

**Goal.** Implement the social and reward layer with hard limits and auditability, keeping it optional and non-pay-to-win.

**Files/packages touched**

- `packages/gamification/src/economy/` (`spark-allowance.ts`, `spark-economy-service.ts`)
- `packages/gamification/src/gifts/` (`gift-catalog.ts`, `gift-service.ts`, `collusion-guard.ts`, `gift-effects.ts`)
- `packages/gamification/src/achievements/` (`achievement-catalog.ts`, `achievement-engine.ts`)
- `packages/gamification/src/quests/` (`quest-service.ts`, `quest-types.ts`)
- `packages/gamification/src/leaderboards/` (`leaderboard-service.ts`, `ranking.ts`, `seasons.ts`)
- `packages/gamification/src/guilds/` (`guild-service.ts`, `guild-roles.ts`)
- `packages/gamification/src/reputation/` (`manager-reputation.ts`, `verified-profile.ts`)
- `apps/cloud-api/src/adapters/persistence/d1|postgres/` (repositories for gifts, achievements, quests, guilds, seasons), migrations
- `packages/gamification/test/`

**Interfaces to create**

- Sparks: `SparkEconomyService` grants manager weekly allowance (typed config constant, UTC week boundary) and rewards on-time approvals; spend/transfer creates append-only `SparkLedgerEntry`; balances are derived from ledger sums; no overdraft.
- Gift catalog (data, versioned): cosmetic themes, titles, badge frames, ship skins, a 24-hour XP boost (`×1.25`, capped, non-stackable — renewal extends/refreshes per documented policy), a **Coffee Break** token pausing streak loss, and a Spark tip. Each item has id, price in Sparks, giftable role restrictions, entitlement/effect type and limits.
- `GiftService`: `sendGift({ senderId, recipientId, giftItemId, message, idempotencyKey, now })`; validates balances, catalog limits, recipient existence/role, message sanitization/length, daily sender/recipient caps; appends Spark ledger entries and `GiftSent` event atomically; recipient opens gift later (UI P5) and effect/entitlement is applied idempotently.
- `CollusionGuard`: rejects gifting to self, to accounts sharing recent project/team/device/IP or recently created/connected accounts per policy, and enforces per-day caps and seasonal anti-farming rules; flags suspicious rings for review. Policies are injectable/testable with time windows.
- Achievements: catalog + engine subscribing to domain events (`PhaseApproved`, `GiftSent`, `StreakMilestone`, etc.) to award idempotent achievements; no XP/Spark side effects unless explicitly defined.
- Quests: weekly quests generated by Gemini from open phases through P3.4's `QuestGenerator` contract (with deterministic fallback template if AI unavailable), stored per guild/developer with progress derived from domain events; no duplicate/reroll farming; expires at UTC week boundary.
- Leaderboards: seasonal scopes per project, guild, global; ranking by verified XP/approvals with deterministic tie-breakers (earlier achievement time, then userId); seasons have explicit start/end, snapshots/finalization; no raw LOC metrics.
- Guilds: create/join/leave/manage (captain roles), membership invariants, guild-scoped leaderboard and quests; permissions least privilege; audit membership changes.
- Manager Reputation: pure scoring from spec quality signals (phase acceptance criteria completeness, rework rate, response time) and fast approvals; bounded score with explanation breakdown. Verified profile: public opt-in profile with work history (phases completed, tests evidence, approvals) derived from ledger/audit facts, no private data.
- Repositories/ports for all aggregates and migrations for `gifts`, `gift_entitlements`, `achievements`, `user_achievements`, `quests`, `quest_progress`, `guilds`, `guild_members`, `seasons`, `leaderboard_snapshots`, `manager_reputations`; event subscribers idempotent via event ids.

**Tasks**

1. Implement Sparks allowance/grant/spend/transfer rules and ledger integration; test weekly boundary and on-time approval reward.
2. Implement gift catalog + `GiftService` transaction path (debit sender, credit/hold, record gift, emit event); create migration tables with idempotency keys.
3. Implement `CollusionGuard` checks and daily caps with clear typed errors; wire audit logs for gift sends/rejections (do not leak private signal details to users).
4. Implement achievement engine, quest service (AI + fallback), guilds, seasonal leaderboard computation/snapshots and manager reputation/verified profile queries.
5. Add API-facing DTOs/contracts where needed (full route wiring in P4.3) and repository adapters passing contract suites on D1 and Postgres.
6. Add tests for all rules, especially idempotent event handling and boundary times.

**Tests required**

- Unit: gift purchase/send/open/effect idempotency; insufficient Sparks; non-stackable boost cap; Coffee Break pauses streak; catalog limits; collusion guard cases (self, shared project/device/recent account, daily cap); achievement unlocking; quest expiry; guild permissions; ranking tie-breakers; season finalization; reputation breakdown.
- Property (`fast-check`): ledger balances never negative; gift send conserves/records Sparks conservation invariant; leaderboard ordering deterministic/transitive; caps hold on arbitrary gift sequences.
- Integration: event subscriber processes duplicate domain events exactly once; D1/Postgres repository contracts; concurrent gift sends cannot overspend.
- Privacy: verified profile exposes only opt-in public facts; collusion signals never returned to gift sender.

**Definition of done**

- [ ] Sparks, gifts, collusion guards, achievements, quests, guilds, leaderboards, reputation and verified profiles are implemented and tested.
- [ ] Every XP/Spark/gift mutation is an attrributed, idempotent, ledger-backed entry with audit log.
- [ ] No self-gifting, no collusive farming, no pay-to-win mechanics.

### P4.3 API wiring, event subscribers, seasonal reset and full test suite

**Goal.** Connect the gamification engine to the running Cloud API and event bus, expose role-appropriate endpoints and jobs, and finish with exhaustive unit and property tests.

**Files/packages touched**

- `apps/cloud-api/src/http/routes/gamification.ts`, `gifts.ts`, `leaderboards.ts`, `guilds.ts`, `quests.ts`, `profile.ts`, `achievements.ts`
- `apps/cloud-api/src/adapters/events/` (subscribers mapping domain events to XP/achievements/quests/notifications)
- `apps/cloud-api/src/adapters/jobs/` (weekly Sparks allowance, season rollover/reset, quest generation, leaderboard snapshot, streak maintenance)
- `apps/cloud-api/src/composition/` wiring
- `apps/cloud-api/test/gamification/`, `apps/cloud-api/test/integration/`

**Interfaces to create**

- Endpoints under `/api/v1` (auth + RBAC + rate limits + Zod):
  - `GET /me/progression` (XP, level, rank, progress, streak, active boost).
  - `GET /me/ledger` (paginated XP and Spark ledger entries, read-only).
  - `GET /projects/:id/leaderboard`, `GET /guilds/:id/leaderboard`, `GET /leaderboards/global?season=`.
  - `GET /me/gifts` (inbox), `POST /gifts/:id/open`, `POST /projects/:id/gifts` (manager sends gift; validated/collusion-guarded).
  - `GET /gifts/catalog`.
  - `GET /guilds`, `POST /guilds`, `POST /guilds/:id/join`, `POST /guilds/:id/leave`, membership management.
  - `GET /me/achievements`, `GET /me/quests`, `GET /me/profile` and `GET /profiles/:userId` (public opt-in verified profile).
  - `GET /managers/:userId/reputation` (explanation breakdown).
- Event subscribers (Observer/Event bus): `PhaseApproved`, `PhaseSubmittedForReview`, `PhaseAbandoned`/lease-expired, test/CI completion evidence, `GiftSent`, `GiftOpened`, membership changes → idempotent XP/gift/achievement/quest/notification handlers. Subscribers live in adapters/composition (application use cases call them via event bus), never in domain.
- Jobs: weekly manager Spark allowance grant (Monday 00:00 UTC), seasonal finalize+reset (ledger is never deleted; new season windows/baselines), weekly quest generation via `QuestGenerator` + fallback, daily streak evaluation, suspicious-activity report.
- Notification payloads for gift received, level-up, achievement unlocked, quest complete, streak at risk (consumed by P5 web via SSE/notifier).

**Tasks**

1. Wire gamification services and repositories in both Cloud API runtimes; register event subscribers after unit-of-work commit.
2. Implement routes with owner/role checks and pagination; ensure gift recipient privacy and read-only ledger endpoints.
3. Implement jobs with idempotency keys; test manual clock rollover for weekly/season boundaries; ensure resets never mutate or delete historical ledger entries.
4. Connect quest generation to P3.4 `QuestGenerator` with deterministic fallback and usage ticks; rate limit generation.
5. Write exhaustive unit tests for remaining uncovered branches plus `fast-check` property suites; add integration tests for full event flow: phase approved → XP ledger + progression change + SSE event + notification.
6. Update OpenAPI artifact, ADRs (XP constants/curve/gift policies) and audit queries for gift/XP operations.

**Tests required**

- Integration: event-to-XP-to-SSE flow; duplicate events idempotent; gift send/open flow with ledger and entitlements; leaderboard queries; season rollover preserves ledger and resets seasonal ranking; weekly allowance exactly once per week per manager on both schedulers.
- Property: XP/Spark/level/leaderboard/gift guards under arbitrary sequences (as in P4.1/P4.2, wired end-to-end).
- API security: developers cannot send gifts/bonus XP; managers cannot modify ledger; users only see own ledger/inbox (profiles public only when opted in); rate limits on gifting/generation.
- OpenAPI drift, runtime integration tests on Miniflare + Node.

**Definition of done**

- [ ] Gamification endpoints, subscribers and jobs work on both runtimes and are covered by unit, property and integration tests.
- [ ] Every XP/Spark/gift change is ledger-backed and audited; SSE/notifier events emitted.
- [ ] No open findings from anti-abuse review; docs and OpenAPI updated.

## Phase definition of done

- [ ] P4.1–P4.3 complete and ticked on the P4 issue.
- [ ] XP rules are strategies; level curve, streaks, gifts, collusion guards and ranking have unit + property tests.
- [ ] Ledger tables are append-only with compensating entries only; idempotency verified on D1 and Postgres.
- [ ] All quality gates pass; PR merged, `lock.txt` DONE and issue closed.
