# ADR-0012: Quality gates, contract tests and testing strategy

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P0–P9

## Context

Conductor is built by multiple AI agents working concurrently with limited human review capacity.
Architecture drift, dialect mismatches between D1 and Postgres, secret leaks, claim races and UI
regressions must be caught automatically. Tests must be fast, deterministic and runnable without
live services (Gemini, GitHub, WSL2) in CI. At the same time, the test strategy must eventually
prove real end-to-end behavior, load capacity and failure resilience.

## Decision

**Test-first:** every domain rule, use case and adapter ships with tests written before or with the
implementation. Unit tests never call live APIs.

**Layers of verification:**

1. **Static gates:** `pnpm lint` (ESLint incl. boundaries and no-restricted-imports),
   `pnpm format:check` (Prettier), `pnpm typecheck` (`tsc -p tsconfig.typecheck.json --noEmit`
   covering all workspaces and tests), `pnpm deps:check` (dependency-cruiser). Root
   `pnpm verify` runs all of these plus `pnpm test:coverage` and `pnpm build`.
2. **Unit and property tests:** Vitest with per-file 90% line coverage thresholds on
   `packages/domain/src` and `packages/application/src` (and equivalent rigor for pure engine
   logic). `fast-check` for state-machine/graph/ledger/XP invariants. `FakeClock`, sequential IDs
   and injected randomness remove time and flakiness.
3. **Fakes and builders in `@conductor/testing`:** in-memory repositories, `InMemoryUnitOfWork`,
   `InMemoryClaimLease`, `InMemoryEventBus`, `FakeLlm`, `FakeSandbox`, `FakeAgentAdapter`,
   auth/session fakes and entity builders. Fakes never live in production packages; test-only
   inspection hooks stay in the testing package.
4. **Port contract suites:** repository/unit-of-work, claim lease, LLM, sandbox, agent adapter,
   event bus, notifier, clock and quota-store contracts are executable suites from
   `@conductor/testing`. Every adapter (D1 via Miniflare, Postgres via CI service container,
   Durable Object adapters, WSL2/container adapters with fake command runners, agent adapters)
   passes the relevant suite. In-memory fakes also run the suites as harness self-tests.
5. **Runtime integration suites:** the same HTTP/API integration suite runs against Workers
   (Miniflare with D1, Durable Objects, Queues) and Node (Hono + real PostgreSQL), including
   concurrency tests (claim storms), lease sweeps, SSE replay, auth/pairing and migration tests.
   External services use fakes injected in composition.
6. **Browser end-to-end (P5+):** Playwright with Chromium, seeded test API (fake AI/GitHub
   providers), axe accessibility scans, visual baselines, keyboard and reduced-motion/Serious Mode
   coverage, realtime replay tests. The PR-only CI `e2e` job skips explicitly until
   `playwright.config.ts` exists, then runs the suite.
7. **Packaging and release smoke (P8):** SEA binaries run `--version`/`--self-check` on Windows,
   Linux and macOS runners; container stack smoke against Postgres; deployment verification
   scripts for Cloudflare/staging.
8. **Hardening (P9):** security header/secret scans and `pnpm audit`, full end-to-end journeys
   with fake providers, HTTP/SSE/claim-storm load tests with documented thresholds, and Gemini
   key-pool fault-injection chaos tests with property-based sequences.

**CI (`.github/workflows/ci.yml`):** triggered on pushes to `main` and on pull requests with
concurrency cancellation and read-only permissions. Jobs: `lint` (ESLint, Prettier,
dependency-cruiser), `typecheck`, `test` (coverage gate + coverage artifact), `build`, PR-only
`e2e`, and `lock-verify` (`scripts/lock.sh verify` with `issues: read`; no-ops until `lock.txt` and
`scripts/lock.sh` exist). Node 22 and the pinned pnpm version with `--frozen-lockfile`.

**Hooks:** Husky pre-commit runs `lint-staged` (Prettier/ESLint on staged files); commit-msg runs
commitlint (Conventional Commits). Hooks are a convenience; CI is the enforcement.

**Phase protocol:** `scripts/lock.sh verify` checks `lock.txt` against GitHub issues (title,
labels, state, dependencies, checklist completeness, no extra `phase` issues). CI must be green
and `pnpm verify` must pass before a PR merges and a phase is marked DONE.

## Consequences

### Positive

- Architecture, formatting, typing and behavior are enforced automatically on every push.
- Contract suites make adapter swaps safe and force D1/Postgres/DO parity.
- Deterministic fakes keep tests fast and offline-safe; CI failures are reproducible.
- Quality thresholds (90% per file on inner layers) prevent untested rule code.
- Playwright, load, chaos and security suites arrive exactly when the corresponding product
  surface exists.

### Negative / costs

- Contract/integration suites increase CI time (Miniflare + Postgres + Playwright + packaging).
- Maintaining fakes and contract suites is real engineering work when ports change.
- Per-file coverage gates can be strict for small glue files; tests must target real behavior
  rather than trivial coverage.
- Some defects only appear on real external systems; fakes and opt-in real-runtime smoke tests
  (WSL2/container, provider validation) complement but never replace them.

## Alternatives considered

- **Only unit tests with mocked modules** — misses wiring and dialect issues; ports/fakes and
  integration suites are preferred over module mocks.
- **Only end-to-end tests** — slow, flaky and poor at pinpointing failures; not sufficient for
  parallel agents.
- **Lower coverage thresholds** — rejected; inner layers are small and must stay fully exercised.
- **Testing against live Gemini/GitHub in CI** — secrets, cost and nondeterminism; rejected.
- **No architecture lint, review only** — reviews do not scale to parallel agent volume;
  automated boundaries have already caught violations at bootstrap.

## Compliance and verification

- Root `package.json` scripts and `.github/workflows/ci.yml`.
- `vitest.config.ts` coverage thresholds; `eslint.config.js`; `.dependency-cruiser.cjs`.
- `scripts/lock.sh verify`; phase plans list required tests per subphase.
- Every phase's definition of done requires `pnpm verify` and green CI.

## Links

- [`AGENTS.md`](../../AGENTS.md)
- [`docs/architecture.md`](../architecture.md)
- [`docs/lock-protocol.md`](../lock-protocol.md)
- [ADR-0001](0001-monorepo-and-tooling.md)
- [ADR-0002](0002-clean-architecture-and-ports.md)
