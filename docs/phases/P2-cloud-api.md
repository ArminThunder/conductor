---
id: P2
title: Cloud API and persistence
slug: cloud-api
depends_on: [P1]
---

# P2 — Cloud API and persistence

## Goal

Ship the Conductor Cloud API as a real Hono application with reproducible persistence, authentication, project/phase/claim endpoints, atomic lease-backed claiming, SSE realtime events and audit logging — running the same application code on Cloudflare Workers (D1, Durable Objects, Queues) and plain Node.js (Postgres), with adapters wired only in each composition root.

## Dependencies

- Blocked by P1 (domain, application ports/use cases, contracts, fakes and contract suites).

## Subphases

### P2.1 Drizzle schemas, migrations and repository adapters

**Goal.** Persist the domain model through repository ports using Drizzle on two dialects, proving both adapters satisfy the same contract tests.

**Files/packages touched**

- `apps/cloud-api/src/adapters/persistence/schema/` (`sqlite/`, `postgres/`, shared column helpers)
- `apps/cloud-api/src/adapters/persistence/d1/` (D1 repositories + unit of work)
- `apps/cloud-api/src/adapters/persistence/postgres/` (Postgres repositories + unit of work)
- `apps/cloud-api/migrations/d1/`, `apps/cloud-api/migrations/postgres/`
- `apps/cloud-api/test/contracts/`

**Interfaces to create**

- Tables: `users`, `sessions`, `oauth_accounts`, `access_tokens`, `device_pairings`, `projects`, `phases`, `subphases`, `phase_dependencies`, `claims`, `claim_events`, `audit_logs`, `gemini_keys` (metadata/encrypted blob columns prepared), `key_usage_events`, `gifts`, `xp_ledger`, `spark_ledger`, `achievements`, `quests`, `guilds`, `guild_members` — later phases add columns/tables through new migrations only.
- Constraints/indexes: unique email, unique `(provider, provider_account_id)`, unique active claim per phase (partial unique index / transaction guard), unique `(user_id, phase_id, lease_state='active')`, foreign keys, optimistic `version` columns on mutable aggregates, indexes for phase marketplace queries, lease expiry sweeps and audit lookup.
- Repository classes implementing every P1 repository port plus `UnitOfWorkPort`:
  - `D1UnitOfWork` uses D1 batch/transaction semantics available on Workers; `PostgresUnitOfWork` uses `BEGIN/COMMIT/ROLLBACK` with row-level locks where needed.
  - `D1ClaimRepository`/`PostgresClaimRepository` enforce one active claim via DB constraint and version check.
- Migration runner: `scripts/migrate.ts` (or per-adapter runner) applying versioned SQL migrations in order, idempotent and transactional where supported; never auto-drops data.
- Mapping layer between persistence rows and pure domain entities; persistence types never leak into application/domain.

**Tasks**

1. Model the schema for SQLite/D1 and Postgres with matching logical constraints (timestamps as ISO UTC text or timestamptz consistently mapped; integer XP/Sparks; JSON text for structured payloads with schema version).
2. Generate versioned migration files for each dialect and commit both sets under `apps/cloud-api/migrations/`; add a migration check test that detects schema drift.
3. Implement repository adapters and maps; use constructor injection only, no global DB module.
4. Implement transaction/unit-of-work semantics so use cases can commit aggregate + ledger + outbox/event rows atomically; events are published only after commit.
5. Run the P1 repository contract suite against D1 (Miniflare) and Postgres (service container in CI or Testcontainers equivalent), plus adapter-specific tests.
6. Add in-memory adapter only in `@conductor/testing` for unit tests; production uses D1/Postgres.

**Tests required**

- Contract: every repository port suite passes on D1 and Postgres (CRUD, unique conflicts, version conflicts, pagination, transactions/rollback).
- Migration: empty DB migrates to latest; repeated migrate is a no-op; SQLite and Postgres schema snapshots agree on logical tables/columns.
- Error mapping: unique/foreign-key violations become typed application conflicts/not-found errors.
- Integration: concurrent insert of an active claim for the same phase yields exactly one winner on each adapter.

**Definition of done**

- [ ] Drizzle schemas, versioned migrations and both repository adapter sets exist.
- [ ] Both adapters pass the same contract tests and concurrency tests.
- [ ] No persistence type or Drizzle import exists outside the adapters/composition root.

### P2.2 Hono application, validation, errors, rate limits and structured logging

**Goal.** Expose a clean Hono API composed at a single composition root, validating at the edge and delegating all decisions to use cases.

**Files/packages touched**

- `apps/cloud-api/src/http/` (`app.ts`, `routes/`, `middleware/`, `error-mapper.ts`, `openapi.ts`)
- `apps/cloud-api/src/composition/` (`container.ts` or `create-app.ts` per runtime)
- `apps/cloud-api/src/adapters/` (`clock.ts`, `id.ts`, `event-bus/`, `rate-limit/`, `logger.ts`)
- `apps/cloud-api/test/http/`

**Interfaces to create**

- `createApp(deps: AppDependencies): Hono` — pure factory accepting use cases, auth middleware, event bus, config and logger; route modules return Hono routers and contain no business logic.
- Env/config shape `CloudApiEnv` parsed with Zod exactly once in each entry (`parseEnv(raw)`); typed values passed down; no direct `process.env`/`env.X` access outside composition roots.
- HTTP conventions: `/api/v1` prefix; JSON request IDs (`X-Request-Id` generated or propagated); standard error envelope `{ error: { code, message, details?, requestId } }`; Zod validation of params/query/body via contracts; unknown fields rejected.
- Middleware: request ID, structured logger, rate limiter (`RateLimiterPort` strategy per IP/user/route), security headers, CORS allowlist, body size limit, CSRF protection for cookie sessions, authentication and RBAC.
- Auth middleware contract: `requireAuth`, `requireRole('manager' | 'developer')`, `requireScope(scope)`; attaches a typed principal to Hono context.
- Rate limits: auth endpoints strict per IP+email, claim endpoints per user+phase, AI endpoints per user/key, general API per principal; returns `429` with `Retry-After` and `rate_limited` code.
- Structured logger (`LoggerPort`): JSON lines with level, message, requestId, route, userId (pseudonymous), duration, outcome; redacts `Authorization`, cookies, keys and prompts carrying secrets.
- `openapi.ts`: emits OpenAPI 3.1 document generated from contracts/routes; served at `/api/v1/openapi.json`; drift test compares generated output to committed artifact.
- Health endpoints: `GET /healthz` (liveness) and `GET /readyz` (checks storage binding).

**Tasks**

1. Build the Hono app factory with a hand-written composition root (no DI container); inject every dependency explicitly.
2. Implement validation middleware that parses with Zod contracts and maps failures to `validation_failed` with safe details.
3. Implement centralized error mapping from application/domain error taxonomy to HTTP status/codes; unexpected errors log with requestId and return generic `internal_error`.
4. Implement rate limiting through `RateLimiterPort` and adapters for D1/Postgres/in-memory tests; add structured logging and request IDs.
5. Wire OpenAPI generation and a test that fails when committed `openapi.json` is stale.
6. Add security headers (HSTS, X-Content-Type-Options, Referrer-Policy, CSP for API docs/static apps) and CORS allowlist from typed config.

**Tests required**

- HTTP unit tests with Hono `app.request` and fake use cases: validation failure shapes, error mapping table, request ID echo, rate-limit 429 + `Retry-After`, RBAC 401/403, CSRF rejection, security headers.
- OpenAPI snapshot/drift test.
- Logging redaction tests (secrets never appear in log output).
- Contract tests for `RateLimiterPort` and `LoggerPort` fakes.

**Definition of done**

- [ ] `createApp` wires all HTTP routes through use cases; route handlers are thin (no business logic).
- [ ] Validation, error envelope, request IDs, rate limiting, logging, OpenAPI and security headers are tested.
- [ ] Typed config is parsed only in composition roots; grep/test enforces no stray `process.env`.

### P2.3 Authentication, sessions, GitHub OAuth and local-app pairing

**Goal.** Provide secure account lifecycles for browser and local-app clients with least-privilege tokens and CSRF-safe cookie sessions.

**Files/packages touched**

- `packages/application/src/ports/` (auth ports finalization: `PasswordHasherPort`, `SessionRepository`, `AccessTokenRepository`, `OAuthProviderPort`, `DevicePairingRepository`)
- `apps/cloud-api/src/adapters/auth/` (`webcrypto-password-hasher.ts`, `session-store.ts`, `github-oauth.ts`, `token-hasher.ts`, `csrf.ts`)
- `apps/cloud-api/src/http/routes/auth.ts`, `routes/me.ts`, `middleware/auth.ts`
- `apps/cloud-api/test/auth/`

**Interfaces to create**

- Endpoints:
  - `POST /api/v1/auth/register` (email + password + role choice `manager|developer`; password policy; verified email flag false initially).
  - `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/session`.
  - `POST /api/v1/auth/role` (switch role or create separate role profile per spec; audit logged).
  - `GET /api/v1/auth/oauth/github/start` and `/callback` (OAuth state + PKCE/state cookie, account linking by verified email or explicit link flow).
  - Local-app pairing (device-code style): `POST /api/v1/auth/device/start` (returns device code + user code + interval/expiry), browser `POST /api/v1/auth/device/approve` (authenticated user approves user code), local `POST /api/v1/auth/device/token` (poll; one-time exchange for short-lived + refresh PAT/access token).
  - PAT management: `GET/POST/DELETE /api/v1/me/tokens` (display prefix + last4 only, scopes, expiry, lastUsedAt, revoke).
- `PasswordHasherPort`: PBKDF2 via Web Crypto with per-user random salt, versioned parameters/iterations stored alongside hash, constant-time comparison; parameters tuned per runtime.
- Sessions: random 256-bit session id stored hashed in DB; cookie `httpOnly`, `Secure`, `SameSite=Lax` (or Strict with OAuth exceptions), path `/`, short idle + absolute expiry, rotation on login/privilege change, server-side revocation. CSRF synchronizer/double-submit token required on state-changing cookie-authenticated routes.
- Access tokens: device flow issues high-entropy opaque tokens stored only as SHA-256 hash with prefix for lookup; scopes least privilege (`phases:read`, `phases:claim`, `phases:progress`, `profile:read`); expiry + refresh rotation; revoke immediately invalidates.
- GitHub OAuth adapter: authorization code flow with state validation, redirect allowlist, no client secret in logs/code; tokens encrypted or not stored long-term (only provider identity + optional encrypted token if needed, behind port).
- RBAC middleware: role checks and token scope checks; deny by default.

**Tasks**

1. Implement PBKDF2 hasher (Web Crypto only) with tests using Web Crypto in Node/Miniflare; tune iterations and encode version+salt+hash in one string.
2. Implement session repository use cases and Secure cookie handling; add CSRF token issuing/verification for cookie mutations.
3. Implement GitHub OAuth adapter behind `OAuthProviderPort` with a fake provider for tests; include account-linking rules and error paths.
4. Implement device-code pairing state machine (pending → approved/denied → consumed/expired) with polling interval and rate limits; tokens hashed at rest.
5. Add `/me` profile endpoints and token management; never return password hashes, raw tokens or secrets in any response/log.
6. Add RBAC/scope checks to all protected routes and audit events for register/login/logout/token issue/revoke/oauth link.

**Tests required**

- Unit/contract: password hashing determinism, per-salt uniqueness, verify success/failure, rehash-on-parameter-change policy.
- HTTP: cookie flags, session expiry, session rotation, CSRF missing/invalid rejection, OAuth state mismatch rejection, device flow happy path + expired/denied/replay rejection, PAT revocation, RBAC 403 table.
- Security: no raw token/password/hash in logs or API responses; constant-time compare test; rate limits on login/device polling.
- Integration (Miniflare + Node): full auth journey and session persistence across requests.

**Definition of done**

- [ ] Register/login/logout/session/role switch and GitHub OAuth work with tests.
- [ ] Device pairing + PAT issue/revoke flow works and is covered end-to-end at API level.
- [ ] CSRF-safe cookie sessions, hashed tokens, RBAC middleware and audit logging are in place.

### P2.4 Projects, phases, claims, leases, realtime events and audit log

**Goal.** Deliver the core Conductor loop over HTTP with atomic claim leases on both runtimes, SSE updates and a complete audit trail.

**Files/packages touched**

- `apps/cloud-api/src/http/routes/projects.ts`, `phases.ts`, `claims.ts`, `events.ts`, `audit.ts`
- `apps/cloud-api/src/adapters/leases/` (`durable-object-claim-lease.ts`, `db-claim-lease.ts`)
- `apps/cloud-api/src/adapters/realtime/` (`sse-hub.ts`, `durable-object-realtime.ts`, `in-process-event-bus.ts`)
- `apps/cloud-api/src/adapters/jobs/` (scheduler/queue adapters for lease sweep, later shared with P3/P4)
- `apps/cloud-api/test/integration/` (Miniflare + Node suites)

**Interfaces to create**

- Project endpoints (manager): `POST /api/v1/projects` (create with brief, repo URL, visibility, budget; validates limits), `GET /api/v1/projects`, `GET /api/v1/projects/:id`, `PATCH /api/v1/projects/:id`, `POST /api/v1/projects/:id/publish` (publishes generated/edited phases with dependencies), `GET /api/v1/projects/:id/phases`.
- Phase endpoints: `GET /api/v1/phases` (marketplace filters: ready, status, tags, pagination), `GET /api/v1/phases/:id`, `POST /api/v1/phases/:id/claim`, `POST /api/v1/phases/:id/heartbeat`, `POST /api/v1/phases/:id/release`, `POST /api/v1/phases/:id/submit`, `POST /api/v1/phases/:id/approve`, `POST /api/v1/phases/:id/reject`, `POST /api/v1/phases/:id/block`, `POST /api/v1/phases/:id/unblock`.
- `ClaimLeasePort` contract: `acquire(phaseId, developerId, ttlMs, now)`, `renew(claimId, developerId, ttlMs, now)`, `inspect(phaseId)`, `release(claimId, actorId, now)`, `sweepExpired(now)`. Exactly-once acquire under concurrency.
  - Workers adapter: Durable Object `ClaimLeaseDurableObject` keyed by phase id, serializes requests, persists lease with alarm for expiry; binding injected in composition root.
  - Node adapter: database transaction with row lock / conditional update and expiry timestamp; periodic in-process scheduler sweep.
- Realtime: `EventBusPort` publishes persisted domain events + transient progress events. `GET /api/v1/events` SSE stream (authenticated, heartbeat comments every 15s, `Last-Event-ID` replay window from event log); event types for phase claimed/released/progress/submitted/approved/rejected/blocked, XP/level-up/gift, notifications. Durable Object fan-out adapter on Workers; in-process pub/sub on Node.
- Background jobs: Cloudflare Queues/Cron adapters and in-process scheduler adapter for lease expiry sweeps (later XP resets, model discovery, digests). Lease sweeps must be idempotent.
- Audit log: append-only `audit_logs` entries for claims, lease renewals/releases/expiry sweeps, phase transitions, approvals, auth events, key usage (P3), gift/XP changes (P4); query endpoint for managers/admins with filters and pagination. Actor, action, target, timestamp, requestId, metadata (redacted).
- Error semantics: claim conflict `409 claim_conflict`, lease expired `409 lease_expired`, invalid transition `409 invalid_transition`, dependency not ready `409 dependency_not_ready`, stale heartbeat → lease expiry handled by sweeper.

**Tasks**

1. Implement project/phase/claim routes calling P1 use cases; wire validation with contracts; enforce role permissions (managers create/publish/approve/reject/gift; developers claim/heartbeat/submit).
2. Implement `ClaimLeasePort` both adapters and pass the shared contract suite including a concurrent acquire stress test (≥ 50 parallel acquires, exactly one winner).
3. Implement SSE hub with authenticated streams, per-user filtering (private projects), heartbeat frames, automatic disconnect cleanup and `Last-Event-ID` replay; test with streaming fetch.
4. Implement lease sweep job on both runtimes; sweep emits `PhaseAbandoned`/lease-expired events and audit entries.
5. Persist audit logs in the same unit of work as the state change and expose an audit query endpoint (manager only for own projects; redact sensitive metadata).
6. Add integration tests running the same API suite against Miniflare (Workers) and Node (Postgres via Docker/CI service).

**Tests required**

- Integration (both runtimes): manager creates project → publishes phases with dependencies → developer claims only ready phases → heartbeat renews → submit → manager approves → audit entries exist.
- Concurrency: parallel claim attempts produce one 201 and the rest 409; lease expiry allows re-claim only after TTL/sweep; heartbeat by wrong user 403; release by unrelated user rejected.
- SSE: connect, receive claim/progress events, reconnect with Last-Event-ID, unauthorized private project events filtered, clean unsubscribe.
- Audit: every claim/transition writes exactly one audit row with requestId/actor; audit immutability (no update/delete API).
- Authorization matrix for all endpoints.

**Definition of done**

- [ ] Projects, phases, claims, leases, SSE, sweeps and audit endpoints are complete and tested on both adapters.
- [ ] Exactly-once claim behavior is proven under concurrency on Durable Object and DB-transaction adapters.
- [ ] Integration suite runs green on Miniflare and Node.

### P2.5 Worker and Node composition roots, configuration and deployment artifacts

**Goal.** Boot the same Hono app on Cloudflare Workers and plain Node.js with only adapters/composition differing, including typed env parsing and reproducible local/CI runs.

**Files/packages touched**

- `apps/cloud-api/src/entries/worker.ts`, `entries/node.ts`
- `apps/cloud-api/src/composition/worker-container.ts`, `node-container.ts`
- `wrangler.jsonc` (or `wrangler.toml`) in `apps/cloud-api/`, `Dockerfile`, `.env.example`, `drizzle.config.*`
- `apps/cloud-api/scripts/` (migrate, seed-dev), `apps/cloud-api/test/runtime/`

**Interfaces to create**

- `WorkerEnv` (`wrangler` bindings: D1 `DB`, Durable Objects `CLAIM_LEASE`, `REALTIME_HUB`, optional `QUEUE`, static assets binding if serving web) with secrets (`SESSION_SECRET`, `KEY_ENCRYPTION_SECRET`, `GITHUB_OAUTH_CLIENT_SECRET`, `GEMINI_API_KEY` not required globally) parsed through Zod in `createWorkerApp(env, ctx)`.
- `NodeConfig` parsed from `process.env` exactly once in `entries/node.ts` via Zod (`DATABASE_URL`, `PORT`, `HOST`, `SESSION_SECRET`, `KEY_ENCRYPTION_SECRET`, OAuth secrets, public base URL, allowed origins); passed into `createNodeApp(config)`.
- Composition roots: hand-written factories choosing repositories, unit of work, lease adapter, event bus, scheduler, auth adapters; zero runtime branching inside use cases/domain/HTTP handlers.
- Node server using `@hono/node-server`, graceful shutdown on SIGTERM/SIGINT, `/healthz` and `/readyz`, migration command separate from serving.
- Worker entry exporting `fetch` (and DO classes, queue consumer if enabled); local development via Wrangler with Miniflare; `wrangler.jsonc` documents bindings/migrations.
- Dockerfile: multi-stage Node 22 build, production dependencies only, non-root user, `HEALTHCHECK` against `/healthz`, no secrets baked, migration entrypoint documented.

**Tasks**

1. Write Worker and Node composition roots choosing adapters per runtime; ensure the HTTP app factory is identical.
2. Define Zod env schemas and example env files; fail fast at boot with clear messages for missing/invalid config; never log secret values.
3. Configure Wrangler D1/DO/Queues bindings and local `.dev.vars` example; add D1 migration scripts.
4. Add Node Postgres/entrypoint scripts and Dockerfile; add a CI service container or ephemeral Postgres for integration tests.
5. Make the same integration test suite run against both runtimes via Vitest projects / `@cloudflare/vitest-pool-workers` and Node test harness; add a smoke test that boots each entry.
6. Add graceful-shutdown test for Node and binding-completeness test for Worker.

**Tests required**

- Runtime smoke: Worker `fetch` and Node HTTP server answer `/healthz`, `/readyz` and one authenticated endpoint identically.
- Shared integration suite green on both runtimes against real D1/DO (Miniflare) and Postgres.
- Config parsing tests: missing secret, invalid URL/port, unknown env keys handling; secrets redacted in startup logs.
- Docker build (CI) succeeds; container runs as non-root and passes healthcheck (can be a CI job step using `docker build` only if runner supports it).

**Definition of done**

- [ ] The same application and integration suite runs on Workers and Node with no code changes outside entries/composition/adapters.
- [ ] Typed env parsing is the only place environment variables are read; `.env.example` documents all keys with no real secrets.
- [ ] Wrangler config, migrations and Dockerfile are committed and verified.

## Phase definition of done

- [ ] P2.1–P2.5 complete and ticked on the P2 issue.
- [ ] Domain/application remain framework-free; all new adapters are injected via composition roots.
- [ ] Contract, unit, Miniflare Worker and Node integration tests pass; concurrency and auth security tests pass.
- [ ] `pnpm verify` passes, OpenAPI artifact is current, audit logs cover every claim/transition.
- [ ] ADRs updated for any deviations; PR merged, `lock.txt` DONE and issue closed.
