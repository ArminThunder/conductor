---
id: P1
title: Domain and application core
slug: domain-core
depends_on: [P0]
---

# P1 — Domain and application core

## Goal

Build the framework-free heart of Conductor: shared Zod transport contracts, pure domain entities/value objects/events, the phase lifecycle state machine and dependency graph, the Result/error model, all application ports and the core use-case commands, plus the fakes, builders and port contract suites that every later phase tests against.

## Dependencies

- Blocked by P0 (repository, tooling, lock protocol and skill must exist).

## Subphases

### P1.1 Transport contracts and OpenAPI source

**Goal.** Define every shared request/response schema and domain event envelope once, in `@conductor/contracts`, as the single source for runtime validation and generated OpenAPI.

**Files/packages touched**

- `packages/contracts/src/` (`user.ts`, `project.ts`, `phase.ts`, `subphase.ts`, `claim.ts`, `ledger.ts`, `gift.ts`, `event.ts`, `error.ts`, `pagination.ts`, `index.ts`)
- `packages/contracts/test/`
- `packages/contracts/package.json` (add `zod`; OpenAPI generator dev dependency)

**Interfaces to create**

- Zod schemas and inferred types: `RoleSchema` (`manager | developer`), `UserSchema`, `ProjectSchema`, `PhaseSchema`, `SubphaseSchema`, `ClaimSchema`, `GiftSchema`, `XpLedgerEntrySchema`, `SparkLedgerEntrySchema`, `DomainEventEnvelopeSchema`, `ApiErrorSchema`.
- Pagination/query schemas: `PageQuerySchema`, `PageSchema<T>`; ID schemas branded in domain, strings validated as non-empty UUID/ULID in contracts.
- `PHASE_STATUSES` transport enum mirroring the domain lifecycle; `PROJECT_VISIBILITY` (`public | invite_only | private`).
- `generateOpenApi(contracts)`/`openapi.json` script that derives paths later in P2.2 from route metadata, not hand-edited.
- Error codes: `validation_failed`, `unauthenticated`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `quota_exhausted`, `provider_unavailable`, `invalid_transition`, `lease_expired`, `internal_error`.

**Tasks**

1. Add Zod to `packages/contracts`; define primitives (IDs, timestamps as ISO-8601 UTC, pagination, money-like integer Sparks/XP) and reuse them everywhere.
2. Define user/project/phase/subphase/claim/gift/ledger/event/error schemas with `.strict()` objects and bounded strings/arrays.
3. Add discriminated-union event schemas for every event planned in P1.2 (names and payloads versioned with `schemaVersion`).
4. Add a contract test helper that parses round-trip fixtures and rejects extra keys, wrong enum values and out-of-range numbers.
5. Provide an `openapi:generate` script that outputs `packages/contracts/openapi.json` from registered schemas/routes; P2.2 wires real routes into it and CI checks drift.

**Tests required**

- Unit/contract: valid fixtures parse; invalid payloads fail with readable paths; strict objects reject unknown keys; ISO timestamps enforce UTC `Z`.
- Golden/snapshot: serialized JSON schema bundle and OpenAPI document snapshot.
- Architecture: contracts may import domain/application but domain/application never import contracts (ESLint boundaries enforce this).

**Definition of done**

- [ ] All listed schemas exist, are exported from `@conductor/contracts`, and have tests.
- [ ] `pnpm test --filter @conductor/contracts` passes with 90%+ line coverage for contract logic.
- [ ] OpenAPI generation is reproducible and drift-checked in CI.

### P1.2 Pure domain model, state machine and dependency graph

**Goal.** Express all Conductor business rules as pure, immutable TypeScript with no framework, Node, database, React or third-party runtime imports.

**Files/packages touched**

- `packages/domain/src/entities/` (`user.ts`, `project.ts`, `phase.ts`, `subphase.ts`, `claim.ts`, `gift.ts`, `ledger-entry.ts`)
- `packages/domain/src/value-objects/` (`ids.ts`, `email.ts`, `role.ts`, `phase-status.ts`, `xp.ts`, `sparks.ts`, `branch-name.ts`)
- `packages/domain/src/events/` (domain event unions and factories)
- `packages/domain/src/phase/` (`phase-state-machine.ts`, `phase-transitions.ts`, `dependency-graph.ts`, `claim-policy.ts`)
- `packages/domain/src/errors/` (domain error codes as data, not thrown control flow)
- `packages/domain/test/`

**Interfaces to create**

- Entities and branded value objects: `UserId`, `ProjectId`, `PhaseId`, `SubphaseId`, `ClaimId`, `GiftId`, `Email`, `Role`, `XpAmount`, `SparkAmount`, `BranchName`.
- `PhaseStatus = 'draft' | 'published' | 'claimed' | 'in_progress' | 'in_review' | 'done' | 'blocked' | 'abandoned'`.
- `PhaseStateMachine`: `transition(state, command): Result<PhaseState, DomainError>`; allowed edges include `draft→published` (Publish), `published→claimed` (Claim), `claimed→in_progress` (Start/Heartbeat? claim lease activates), `in_progress→in_review` (Submit), `in_review→done` (Approve), `in_review→in_progress` (Reject), `in_progress→blocked` (Block), `blocked→in_progress` (Unblock), `claimed|in_progress|blocked→abandoned` (Abandon/Release), `in_review→in_progress` (Request changes). Every other transition returns a typed `InvalidTransition` error.
- `DependencyGraph`: `addEdge`, `detectCycles(graph): Result<void, CycleError>`, `topologicalOrder(graph)`, `readyPhases(graph, statuses)` — a phase is ready only if published, unblocked, unclaimed, and all dependencies are `done`; cycle detection is deterministic and names the cycle path.
- `ClaimPolicy`: `validateClaim(phase, claimContext, now, leaseDurationMs)` — enforces role, status, dependency readiness, lease expiry and ownership.
- Domain events: `ProjectCreated`, `PhasesPublished`, `PhaseClaimed`, `ClaimHeartbeatRecorded`, `PhaseStarted`, `PhaseSubmittedForReview`, `PhaseApproved`, `PhaseRejected`, `PhaseBlocked`, `PhaseUnblocked`, `PhaseReleased`, `PhaseAbandoned`, `GiftSent`, `XpAwarded`, `SparksTransferred`; each carries `occurredAt`, `aggregateId`, `schemaVersion`.
- Domain invariants: XP/Sparks are non-negative safe integers; ledger entries are append-only; branch names match `phase/Pn-[a-z0-9-]+`; claims require a lease deadline after claim time.

**Tasks**

1. Implement immutable entity factories and guards returning `Result` for expected validation failures; no `throw` for domain rules, no `any`.
2. Encode the full lifecycle table in data; write unit tests per allowed and forbidden transition (exhaustive state × command matrix).
3. Implement dependency graph with DFS/Kahn topological order, cycle reporting, and deterministic ready-phase sorting by phase number.
4. Implement domain event factories with stable type names and payloads; keep them serializable (no classes leaking methods across the wire).
5. Add property-based checks with `fast-check` dev dependency: no cycle passes topological order, no cycle detection accepts a self-loop, transitions never leave the enum, and XP/Sparks arithmetic never goes negative.
6. Keep domain files under 250 lines and functions under 25 lines; split rule tables into data modules where needed.

**Tests required**

- Unit: exhaustive phase state machine table, dependency graph (linear, diamond, cycle, self-loop, disconnected nodes), claim policy, value objects, event factories.
- Property: topological order validity and cycle detection soundness/completeness on random small graphs.
- Coverage: 90%+ lines per file in `packages/domain/src` (CI gate already configured perFile).
- Architecture: `domain-is-pure` and boundary lint pass; no Node/third-party imports.

**Definition of done**

- [ ] All entities, value objects, events, state machine and dependency graph are implemented and exported.
- [ ] 90%+ per-file coverage on domain; property tests pass.
- [ ] No domain source imports any framework, Node API, database, app or npm runtime package.

### P1.3 Application ports, Result/errors and core use cases

**Goal.** Orchestrate domain rules through small command use cases and narrow ports using constructor injection only.

**Files/packages touched**

- `packages/application/src/result.ts`, `errors.ts`
- `packages/application/src/ports/` (one file per port group)
- `packages/application/src/use-cases/` (`create-project.ts`, `publish-phases.ts`, `claim-phase.ts`, `heartbeat-claim.ts`, `release-claim.ts`, `submit-for-review.ts`, `approve-phase.ts`, `reject-phase.ts`, `block-phase.ts`, `abandon-stale-claim.ts`)
- `packages/application/src/dto/` (internal command/query DTOs; transport mapping belongs in contracts/adapters)
- `packages/application/test/`

**Interfaces to create**

- `Result<T, E>` discriminated union (`Ok`/`Err`) with helpers `ok`, `err`, `isOk`, `isErr`, `map`, `flatMap`; `ApplicationError` taxonomy (validation, not found, conflict, unauthorized, forbidden, invalid transition, lease conflict, dependency not ready, rate limited, upstream failure) carrying safe public codes.
- Repository ports (narrow, segregated): `UserRepository`, `ProjectRepository`, `PhaseRepository`, `SubphaseRepository`, `ClaimRepository`, `GiftRepository`, `XpLedgerRepository`, `SparkLedgerRepository`, `AuditLogRepository`, `KeyRepository` (key pool persistence defined with P3).
- Ports: `UnitOfWorkPort` (`run<T>(work): Promise<Result<T, ApplicationError>>`), `ClaimLeasePort` (`acquire`, `renew`, `release`, `inspect`, `sweepExpired`), `ClockPort` (`now(): Date`), `IdPort` (`newId(): string`), `EventBusPort` (`publish(events)`), `LlmPort` (typed `generateStructured<T>` with task/logical-model inputs), `SandboxPort` (`prepare`, `exec`, `snapshot`, `destroy`, `health`), `AgentAdapterPort` (`run` with streaming callbacks and cancellation), `NotifierPort`, plus auth-oriented ports (`PasswordHasherPort`, `SessionRepository`, `AccessTokenRepository`, `OAuthProviderPort`) to be implemented in P2.
- Use-case command pattern: each use case is a class with `execute(command): Promise<Result<Output, ApplicationError>>` and constructor-injected ports only. Signatures include:
  - `CreateProject` (manager creates project with brief, repo URL, visibility, Sparks budget; validates role/limits; emits `ProjectCreated`).
  - `PublishPhases` (validates dependency graph, phase drafts and acceptance criteria; transitions to `published`; emits `PhasesPublished`).
  - `ClaimPhase` (checks dependency-ready via graph/status, acquires lease through `ClaimLeasePort`, transitions lifecycle, emits `PhaseClaimed`).
  - `HeartbeatClaim` (validates owner + active lease, renews lease, emits heartbeat event; returns new expiry).
  - `ReleaseClaim` (owner voluntary release or stale sweep via `AbandonStaleClaim`; resets status, emits `PhaseReleased`/`PhaseAbandoned`).
  - `SubmitForReview`, `ApprovePhase`, `RejectPhase`, `BlockPhase` (authorization for manager vs developer, transition validity, event emission, idempotent behavior where appropriate).
- Event dispatch: use cases collect domain events and publish after successful unit-of-work commit (Observer pattern via `EventBusPort`).

**Tasks**

1. Implement Result and error helpers plus mapping guards from domain errors.
2. Define each port with the smallest interface needed (ISP); no port imports frameworks, Zod or Node.
3. Implement use cases with one orchestration concern each, using `UnitOfWorkPort` around state changes and `ClaimLeasePort` for atomic claims.
4. Ensure clock and IDs come only from ports; no `Date.now()` or crypto calls inside application/domain.
5. Validate idempotency/conflict cases: duplicate active claim returns `conflict`/`lease_conflict`; approve/reject only from `in_review`; blocked requires a reason.
6. Publish events only after successful persistence; never publish from inside a failed transaction.

**Tests required**

- Unit per use case with in-memory fakes: happy path, validation failure, forbidden role, invalid transition, lease conflict, dependency not ready, stale release, event publication order.
- Contract tests for ports once P1.4 fakes exist.
- Coverage: 90%+ per file on application source; no network or filesystem access in tests.

**Definition of done**

- [ ] All listed ports and use cases exist with strict typing and no framework imports.
- [ ] Every use case has unit tests covering success and expected error branches.
- [ ] Application coverage passes 90% per file; boundaries and dependency-cruiser pass.

### P1.4 Testing utilities, fakes and reusable contract suites

**Goal.** Make tests fast, deterministic and consistent for every later adapter and use case through shared fakes, builders and contract suites.

**Files/packages touched**

- `packages/testing/src/fakes/` (in-memory repositories, `FakeClock`, `SequentialIdGenerator`, `InMemoryEventBus`, `InMemoryUnitOfWork`, `InMemoryClaimLease`, `FakeLlm`, `FakeSandbox`, `FakeAgentAdapter`, `RecordingNotifier`, fake auth/session ports)
- `packages/testing/src/builders/` (`aUser`, `aProject`, `aPhase`, `aSubphase`, `aClaim`, `aGift`, `aKey`, `anXpLedger`)
- `packages/testing/src/contracts/` (`repository-contract.ts`, `claim-lease-contract.ts`, `llm-contract.ts`, `event-bus-contract.ts`, `sandbox-contract.ts`, `agent-adapter-contract.ts`, `notifier-contract.ts`, `clock-contract.ts`)
- `packages/testing/test/`

**Interfaces to create**

- `RepositoryContract<TRepository>` suite factories: each adapter calls `runRepositoryContract({ createRepo, cleanup })`; covers CRUD, uniqueness, optimistic version conflicts, pagination and not-found semantics.
- `ClaimLeaseContract`: single winner under concurrent `acquire`, renewal requires active ownership, release allows re-claim, expired leases can be swept, inspect never mutates.
- `LlmContract`: typed structured output validation, retries/fallback observed via fake, timeout and cancellation mapping, usage records.
- `SandboxContract`: idempotent prepare, exec exit/status/stream semantics, snapshot/destroy, health failures.
- `AgentAdapterContract`: prompt-file injection, stdout/stderr streaming callback order, abort, non-zero exit mapping.
- Fakes: fully in-memory, deterministic, no sleeps; fakes expose inspection helpers and test hooks only in `@conductor/testing`, never in production packages.
- Builders produce valid domain entities with overrides; deterministic IDs/timestamps by default.

**Tasks**

1. Implement in-memory repositories with configurable unique conflicts and failure injection, transaction snapshots for rollback tests, and clear state helpers.
2. Implement `InMemoryClaimLease` with explicit lease table and test-only `advanceTime` through `FakeClock`.
3. Implement `FakeLlm` returning queued structured results/errors and recording requests for assertions; no network calls.
4. Implement contract suites with readable failure messages and `vitest`-compatible hooks; keep testing package free of vitest at runtime (types only via peer/dev dependency; environment is Node).
5. Implement `FakeSandbox` and `FakeAgentAdapter` capturing exec/stream calls for P6 tests.
6. Test fakes themselves and run the contract suites against in-memory implementations to prove the harness works.

**Tests required**

- Self-tests for every builder and fake (override behavior, deterministic output, failure hooks).
- Contract suites executed against in-memory adapters (meta-tests) and later reused by P2/P3 adapters.
- Type-level check that fakes satisfy the application ports (assignment compatibility).

**Definition of done**

- [ ] Fakes exist for every core port and are exported from `@conductor/testing`.
- [ ] Builders and contract suites are documented with usage examples in comments and README section.
- [ ] All meta-tests pass; packages/testing builds and is usable by all workspaces.

## Phase definition of done

- [ ] P1.1–P1.4 complete and ticked on the P1 issue.
- [ ] Domain and application source remain framework-free per ESLint boundaries and dependency-cruiser.
- [ ] `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test:coverage && pnpm deps:check && pnpm build` pass.
- [ ] Domain and application coverage ≥ 90% per file; all port contract suites are reusable by later adapters.
- [ ] ADRs under `docs/adr/` updated if any decision changed; PR merged, `lock.txt` DONE and issue closed.
