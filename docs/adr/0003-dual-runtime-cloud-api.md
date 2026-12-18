# ADR-0003: Dual runtime Cloud API — Cloudflare Workers and Node.js

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P2

## Context

Conductor Cloud should be cheap and global for the hosted product (Cloudflare's edge with D1,
Durable Objects and Queues) and also be self-hostable by teams that want to run everything inside
their own infrastructure with PostgreSQL. Forking the API or rewriting business logic per runtime
would double maintenance and let behaviors diverge.

## Decision

We will run **one Hono application and one set of use cases** on two runtimes, with all runtime
differences isolated in adapters and hand-written composition roots:

- **Workers entry** (`apps/cloud-api/src/entries/worker.ts`): parses `WorkerEnv` bindings and
  secrets with Zod, builds the app with `createWorkerApp(env, ctx)`. Adapters use D1 for
  persistence, Durable Objects for claim leases, realtime fan-out and quota windows, and
  Queues/Cron for background jobs. Static Cloud Web assets are served from Workers static assets
  or a separate static host.
- **Node entry** (`apps/cloud-api/src/entries/node.ts`): parses `NodeConfig` from `process.env`
  once with Zod, builds the app with `createNodeApp(config)`. Adapters use PostgreSQL for
  persistence and lease/quota transactions, an in-process event bus and scheduler (the supported
  self-host topology is a single API process plus Postgres), and Node's HTTP server for Hono.
  Production flags cover trusted proxies, secure cookies/HSTS behind TLS termination, graceful
  shutdown and a readiness probe that checks database connectivity and migration state.
- **Use cases, HTTP routes, middleware and contracts are identical on both runtimes.** No runtime
  branching appears in domain, application, use cases or route handlers. Web Crypto–compatible
  primitives (AES-GCM, HKDF, PBKDF2, SHA-256) are used for encryption and hashing so both runtimes
  share the same implementation.
- **Both runtimes pass the same integration suite**: Miniflare (Workers runtime with D1 and
  Durable Objects) and Node with PostgreSQL (CI service container). Adapter differences are hidden
  behind ports verified by shared contract suites.
- **Deployment**: Cloudflare via Wrangler templates/scripts; Node via a multi-stage Docker image
  and Compose stack with PostgreSQL, migrations and health checks (P8.3).

## Consequences

### Positive

- Self-hosting and hosted Cloud share every rule, route and test.
- Teams without Cloudflare can run Conductor on plain Node + Postgres.
- Runtime-specific optimizations (Durable Objects, Queues) remain available where they matter.

### Negative / costs

- Every new adapter or infrastructure feature must be implemented and tested twice (D1/DO and
  Postgres).
- Cloudflare platform limits (CPU time, Durable Object storage, queue semantics) constrain some
  designs (for example SSE fan-out lives in a Durable Object).
- Node scaling beyond one process needs an externalized event bus/scheduler later; the supported
  topology is documented honestly.

## Alternatives considered

- **Cloudflare Workers only** — simplest hosted path, but loses self-hosting and locks users into
  one vendor.
- **Node.js only** — loses edge deployment, Durable Objects and Cloudflare's operational model.
- **Separate API implementations per runtime** — unacceptable duplication and drift.
- **Portable framework or ORM that abstracts everything** — still needs dialect adapters; we
  keep Hono shared and use explicit adapters instead of hidden magic.

## Compliance and verification

- Shared API integration tests run under Miniflare and against Postgres in CI.
- `createWorkerApp`/`createNodeApp` composition tests assert configuration parsing fails fast and
  secrets never appear in errors/logs.
- `pnpm deps:check` and ESLint forbid Node built-ins in domain/application and keep Drizzle/Hono
  out of inner layers.
- Deployment smoke scripts in P8 build and probe both stacks.

## Links

- [`docs/architecture.md`](../architecture.md)
- [`docs/api.md`](../api.md)
- [ADR-0004](0004-persistence-drizzle-d1-postgres.md)
- [ADR-0006](0006-realtime-sse-and-durable-objects.md)
