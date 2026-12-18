# ADR-0004: Persistence with Drizzle on D1 and PostgreSQL

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P2, P3, P4

## Context

Conductor Cloud must persist users, projects, phases and dependencies, claims/lease metadata,
append-only XP and Sparks ledgers, gifts, achievements, quests, guilds, encrypted Gemini key
metadata, audit logs and usage events. It runs on Cloudflare D1 (SQLite semantics) for the
Workers runtime and on PostgreSQL for self-hosted Node. Concurrency-sensitive rules — one active
claim per phase, no double spend of Sparks, idempotent event handling, lease uniqueness — depend
on real database constraints, not only application checks.

## Decision

We will use **Drizzle ORM** behind repository ports with two adapter sets:
`apps/cloud-api/src/adapters/persistence/d1/` and `.../postgres/`, driven by versioned SQL
migrations per dialect.

- **Repositories and unit of work are defined as ports in `packages/application`.** Drizzle types
  and SQL appear only inside the persistence adapters and composition roots; domain, application,
  contracts and HTTP code never import Drizzle.
- **One logical schema, two physical dialects.** Mutable aggregates carry a `version` column for
  optimistic concurrency; timestamps are ISO-8601 UTC (`TEXT` on D1, `timestamptz` mapped to UTC
  on Postgres); XP and Sparks are integers; structured payloads are JSON with a `schemaVersion`.
- **Constraints are authoritative:**
  - unique email and unique `(provider, provider_account_id)` for OAuth accounts;
  - one active claim per phase enforced by a partial unique index (SQLite and Postgres both
    support partial indexes) plus transactional lease acquisition;
  - unique idempotency keys on ledger entries `(source_rule_id, idempotency_key)`, gifts and
    AI/job requests;
  - foreign keys, check constraints for non-negative balances and indexes for marketplace
    filters, lease expiry sweeps, audit lookup and usage queries.
- **Transactions:** `D1UnitOfWork` uses D1 batch/transaction semantics; `PostgresUnitOfWork` uses
  `BEGIN`/`COMMIT`/`ROLLBACK` with row locks where needed. Use cases depend only on
  `UnitOfWorkPort`.
- **Ledgers are append-only.** XP and Sparks tables have no update/delete path in repositories;
  corrections are compensating entries. Migrations never rewrite historical ledger rows.
- **Migrations are forward-only and idempotent.** Each dialect has numbered SQL migrations and a
  runner; repeated runs are no-ops. Migrations never auto-drop data; rollback strategy is
  expand/contract and forward fixes (P8.3 runbook). `_migrations` state feeds `/readyz`.
- **Contract tests prove parity.** The same repository and unit-of-work contract suites run
  against D1 (Miniflare) and PostgreSQL (CI service container), including unique conflicts,
  version conflicts, rollback behavior and pagination.

## Consequences

### Positive

- SQL-level guarantees back the domain's uniqueness and concurrency rules on both runtimes.
- Thin Drizzle mapping keeps SQL visible and lets adapters fall back to explicit SQL for
  dialect-specific features.
- Contract suites catch dialect drift early.

### Negative / costs

- Two migration sets and adapter implementations to maintain.
- D1 and Postgres differ in transaction and locking capabilities; repository contracts must stay
  within the common subset.
- Drizzle's SQLite and Postgres column builders are separate, so shared schema definitions need
  careful organization to avoid duplication.

## Alternatives considered

- **Postgres-only (Cloudflare Hyperdrive + external Postgres)** — loses D1 simplicity for the
  hosted path; possible later as an adapter.
- **D1-only** — no credible self-host story and ties data to one vendor.
- **Prisma** — heavier runtime, generated client friction on Workers, and less direct SQL control.
- **Raw SQL with hand-written mappers** — viable, but Drizzle provides typed schema/migrations
  without hiding the SQL; raw SQL remains allowed inside adapters where Drizzle is insufficient.
- **In-memory or KV persistence** — cannot provide transactional uniqueness for claims/ledgers.

## Compliance and verification

- Repository/unit-of-work contract suites in `@conductor/testing` run on D1 and Postgres in CI.
- Migration tests: empty database migrates to latest, second run is a no-op, dialect snapshots
  agree on logical tables/columns.
- ESLint boundaries and dependency-cruiser keep persistence imports inside `apps/cloud-api`.
- Architecture and API tests assert no Drizzle type or raw SQL leaks into responses or logs.

## Links

- [`docs/architecture.md`](../architecture.md)
- [ADR-0003](0003-dual-runtime-cloud-api.md)
- [ADR-0005](0005-claim-leases-and-lock-file.md)
- [ADR-0009](0009-gamification-ledger-anti-abuse.md)
