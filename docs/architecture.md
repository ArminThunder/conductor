# Conductor architecture

Conductor is a gamified agent project manager for serious engineering. Managers turn project
briefs into dependency-aware phases with AI assistance; developers claim phases and run coding
agents inside isolated sandboxes on their own machines; XP, ranks, Sparks, gifts and quests reward
verified progress while an append-only ledger and audit trail keep everything accountable.

It ships as two products over one codebase and one contract:

- **Conductor Cloud** — accounts, projects, phases, claims/leases, gamification, AI engine, key
  pool, audit logs and realtime events. The same Hono application runs on **Cloudflare Workers**
  (D1, Durable Objects, Queues) or **plain Node.js + PostgreSQL**.
- **Conductor Local** — a single Node executable that launches a loopback-only daemon and web UI
  on `127.0.0.1`, pairs with Cloud, pulls claimable phases, runs agents inside **WSL2 VMs**
  (Ubuntu or Arch) or **containers** (Podman/Docker), enforces git hygiene and streams progress
  back.

## 1. Principles

1. **Clean Architecture.** Dependencies point inward. `domain` and `application` never import
   frameworks, Node built-ins, Cloudflare APIs, databases, React, Zod or provider SDKs.
2. **Ports and constructor injection.** Application owns narrow port interfaces; adapters
   implement them; hand-written composition roots wire each app. No DI container or service
   locator.
3. **`Result` for expected failures.** Domain and application code return
   `Result<T, ApplicationError>`; exceptions are for programmer errors.
4. **One contract, two runtimes.** Zod schemas in `@conductor/contracts` drive request validation,
   response types and the generated OpenAPI document.
5. **Runtime discovery, never guessed model IDs.** All Gemini access flows through `LlmPort`;
   logical model keys resolve against the provider's model list at runtime (ADR-0008).
6. **Sandbox everything local.** Agent commands and git operations for phase work execute only
   inside WSL2/containers (ADR-0010).
7. **Auditable by construction.** Claims, approvals, XP/Sparks, gifts and key usage append to
   ledgers and audit logs; idempotency keys prevent double effects.
8. **Accessible and calm on demand.** WCAG 2.2 AA is the baseline, and Serious Mode plus reduced
   motion disable celebratory motion without hiding information (ADR-0011).

## 2. System context

```mermaid
flowchart LR
  manager["Manager<br/>Cloud Web browser"]
  developer["Developer<br/>Cloud Web + Local Web"]
  cloudWeb["Conductor Cloud Web<br/>React 19 SPA"]
  cloudApi["Conductor Cloud API<br/>Hono on Workers or Node"]
  ai["AI engine<br/>LlmPort + key pool"]
  gemini["Google Gemini API"]
  store["D1 or PostgreSQL<br/>+ migrations"]
  doObj["Durable Objects or Postgres jobs<br/>leases, SSE hub, quota windows"]
  localWeb["Local Web<br/>3D Mission Control UI"]
  localDaemon["Conductor Local daemon<br/>loopback 127.0.0.1"]
  sandbox["Sandbox<br/>WSL2 VM or container"]
  agent["Coding agent<br/>opencode or generic CLI"]
  github["GitHub<br/>repository, PRs, OAuth"]

  manager --> cloudWeb
  developer --> cloudWeb
  cloudWeb --> cloudApi
  developer --> localWeb
  localWeb --> localDaemon
  cloudApi --> store
  cloudApi --> doObj
  cloudApi --> ai
  ai --> gemini
  cloudApi <-->|"pairing, SSE, claims, progress"| localDaemon
  localDaemon --> sandbox
  sandbox --> agent
  agent -->|"branch, push, PR"| github
  cloudApi <-->|"OAuth, PR links"| github
  localDaemon -.->|"git remote"| github
```

## 3. Repository map and workspace responsibilities

| Workspace               | Responsibility                                                                                                                                               | May depend on (ESLint boundaries)             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `packages/domain`       | Pure entities, value objects, domain events, phase state machine, dependency graph, claim policy                                                             | `domain` only                                 |
| `packages/application`  | Use cases, ports, `Result`, `ApplicationError`, DTOs                                                                                                         | `domain`, `application`                       |
| `packages/contracts`    | Zod transport schemas, pagination/query schemas, event envelopes, OpenAPI generation                                                                         | `domain`, `application`, `contracts`          |
| `packages/ai-engine`    | Logical model registry, runtime catalog/matcher, routing, Gemini adapter (sole `@google/genai` importer), resilient client, prompts/services, key pool logic | `domain`, `application`, `contracts`, engines |
| `packages/gamification` | XP rules, level curve, ranks, streaks, ledgers, Sparks, gifts/collusion guard, achievements, quests, leaderboards, reputation (pure rules)                   | `domain`, `application`, `contracts`, engines |
| `packages/ui-kit`       | Guild Observatory tokens, themes, Radix primitives, motion presets, Storybook                                                                                | `contracts`, `ui-kit`                         |
| `packages/testing`      | In-memory fakes, builders and executable port contract suites (test-only; never imported by production code)                                                 | all non-app layers + `testing`                |
| `apps/cloud-api`        | Hono HTTP interface, Workers and Node composition roots, persistence/auth/lease/SSE/AI/job adapters                                                          | all non-app layers + same app                 |
| `apps/cloud-web`        | Conductor Cloud React SPA (marketing, auth, manager workspace, developer workspace, settings)                                                                | `contracts`, `ui-kit`, `testing`, `ui`        |
| `apps/local-agent`      | Launcher, loopback daemon, SQLite state, pairing/sync, sandbox manager, agent runner, git worker, updater                                                    | all non-app layers + same app                 |
| `apps/local-web`        | Local React + Three.js Mission Control UI with 2D fallback, terminal, VM, key and conflict panels                                                            | `contracts`, `ui-kit`, `testing`, `ui`        |

## 4. Clean Architecture layers and dependency direction

Arrows point from a module to its dependencies (inward):

```mermaid
flowchart TB
  subgraph apps["apps - composition roots, HTTP/UI and adapters"]
    cloudApiApp["cloud-api<br/>routes + adapters + entries"]
    localAgentApp["local-agent<br/>daemon + adapters"]
    cloudWebApp["cloud-web"]
    localWebApp["local-web"]
  end
  subgraph outer["Outer reusable packages"]
    engines["ai-engine + gamification<br/>rules and provider adapters"]
    uiKit["ui-kit<br/>tokens + primitives"]
    testing["testing<br/>fakes + contract suites"]
  end
  contracts["contracts<br/>Zod schemas + OpenAPI"]
  application["application<br/>use cases + ports + Result"]
  domain["domain<br/>entities + state machine + graph"]

  cloudApiApp --> engines
  cloudApiApp --> contracts
  cloudApiApp --> application
  cloudWebApp --> uiKit
  cloudWebApp --> contracts
  localWebApp --> uiKit
  localWebApp --> contracts
  localAgentApp --> engines
  localAgentApp --> contracts
  localAgentApp --> application
  engines --> contracts
  engines --> application
  engines --> domain
  contracts --> application
  contracts --> domain
  application --> domain
  uiKit --> contracts
  testing -.-> engines
  testing -.-> application
  testing -.-> domain
```

**Dependency rules enforced in CI:**

| From element                            | Allowed targets (ESLint `boundaries/dependencies`)                   |
| --------------------------------------- | -------------------------------------------------------------------- |
| `domain`                                | `domain`                                                             |
| `application`                           | `domain`, `application`                                              |
| `contracts`                             | `domain`, `application`, `contracts`                                 |
| `engines` (`ai-engine`, `gamification`) | `domain`, `application`, `contracts`, `engines`                      |
| `ui-kit`                                | `contracts`, `ui-kit`                                                |
| `testing`                               | `domain`, `application`, `contracts`, `engines`, `ui-kit`, `testing` |
| `ui` (`cloud-web`, `local-web`)         | `contracts`, `ui-kit`, `testing`, `ui`                               |
| `app` (`cloud-api`, `local-agent`)      | all non-app layers + `app`                                           |

In addition:

- `packages/domain/src/**` and `packages/application/src/**` have `no-restricted-imports` bans on
  Node built-ins (`node:*`), Cloudflare packages, Hono, React, Drizzle, Zod, `@google/genai`,
  `better-sqlite3`, `node-pty`, Vite and Vitest.
- `dependency-cruiser` fails on circular dependencies, domain purity, application inward-only
  dependencies, packages importing apps, Node built-ins in inner layers, and external npm
  packages in inner layers (`pnpm deps:check`).
- Within an engine package, the Gemini SDK may be imported only under
  `packages/ai-engine/src/gemini/**`; all other engine code consumes `LlmPort`.
- `@conductor/testing` is a development-only dependency; production composition roots never
  import fakes.

## 5. Ports and adapters

Ports are owned by `@conductor/application` (engine-specific ports such as `ModelCatalogPort`
belong to the AI engine boundary) and kept narrow. Adapters are selected only in composition
roots.

| Port                                                                                                                    | Purpose                                                   | Cloudflare Workers adapter                     | Node adapter (Cloud or Local)                               | Phase  |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------- | ------ |
| `UserRepository`, `ProjectRepository`, `PhaseRepository`, `SubphaseRepository`, `ClaimRepository`, `AuditLogRepository` | Aggregate persistence and queries                         | Drizzle on D1 (`adapters/persistence/d1`)      | Drizzle on PostgreSQL (`adapters/persistence/postgres`)     | P2     |
| `SessionRepository`, `AccessTokenRepository`, `DevicePairingRepository`                                                 | Hashed sessions, PATs and device pairing state            | D1 repositories                                | PostgreSQL repositories (Cloud); SQLite store (Local state) | P2, P6 |
| `UnitOfWorkPort`                                                                                                        | Atomic commit/rollback around a use case                  | D1 batch/transaction adapter                   | PostgreSQL transaction adapter; SQLite transaction (Local)  | P2, P6 |
| `ClaimLeasePort`                                                                                                        | Atomic claim acquire/renew/release/inspect/sweep          | Durable Object per phase + expiry alarm        | PostgreSQL lease rows + partial unique index + sweep job    | P2     |
| `EventBusPort` / SSE hub                                                                                                | Publish committed events and fan out to streams           | Realtime hub Durable Object + Queues           | In-process pub/sub adapter (single Node process)            | P2, P6 |
| `RateLimiterPort`                                                                                                       | Per-IP/user/route limits with `Retry-After`               | Durable Object or D1 counters                  | PostgreSQL / in-memory window store                         | P2     |
| `PasswordHasherPort`, `OAuthProviderPort`                                                                               | PBKDF2 hashing and GitHub OAuth                           | Web Crypto + GitHub HTTP adapter               | Web Crypto + GitHub HTTP adapter                            | P2     |
| `LlmPort`, `ModelCatalogPort`                                                                                           | Logical model routing, structured generation              | Gemini SDK adapter + runtime model catalog     | Same (shared `@conductor/ai-engine` adapters)               | P3     |
| `GeminiKeyRepository`, `KeyEncryptionPort`, `KeyQuotaStorePort`, `LlmUsageRepository`                                   | Encrypted opt-in key pool, quota windows, usage           | D1 + Web Crypto AES-GCM + quota Durable Object | PostgreSQL + Web Crypto + quota tables                      | P3     |
| `XpLedgerRepository`, `SparkLedgerRepository`, `GiftRepository`, gamification repositories                              | Append-only ledgers, gifts, achievements, guilds, seasons | D1 repositories                                | PostgreSQL repositories                                     | P4     |
| `SandboxPort`                                                                                                           | Isolated execution environments                           | —                                              | Local: `WslSandboxAdapter` or `ContainerSandboxAdapter`     | P6     |
| `AgentAdapterPort`                                                                                                      | Run opencode or a generic CLI agent with streaming        | —                                              | Local: `OpencodeAgentAdapter`, `GenericCliAgentAdapter`     | P6     |
| `GitProviderPort`                                                                                                       | Push branches and open/reuse pull requests                | —                                              | Local: `gh` inside sandbox or REST adapter                  | P6     |
| `CredentialStorePort`                                                                                                   | Device tokens/refresh tokens at rest                      | —                                              | Local: OS credential store with restricted encrypted file   | P6     |
| `NotifierPort`                                                                                                          | Notification delivery (toasts, digests)                   | D1/DO + SSE                                    | In-process notifier + SSE                                   | P2, P4 |
| `LoggerPort`, `MetricsPort`, `ErrorTrackerPort`, `HealthCheckPort`                                                      | Structured logs, metrics, errors and readiness            | JSON logger + Workers observability adapter    | JSON logger + Prometheus-style metrics + diagnostics bundle | P9     |
| `ClockPort`, `IdPort`                                                                                                   | Deterministic time and ID generation in tests             | System clock / random IDs                      | System clock / random IDs (fakes in `@conductor/testing`)   | P1     |

## 6. Composition roots and configuration

Each app has exactly one place that reads the environment and constructs concrete adapters:

- `apps/cloud-api/src/entries/worker.ts` calls `createWorkerApp(env, ctx)` after parsing
  `WorkerEnv` (bindings `DB`, `CLAIM_LEASE`, `REALTIME_HUB`, optional queue bindings, vars and
  secrets such as `SESSION_SECRET`, `KEY_ENCRYPTION_SECRET`, GitHub OAuth credentials) with Zod.
- `apps/cloud-api/src/entries/node.ts` calls `createNodeApp(config)` after parsing `NodeConfig`
  (`DATABASE_URL`, `PORT`, `HOST`, secrets, `PUBLIC_BASE_URL`, trusted proxy/TLS flags) once with
  Zod.
- `apps/local-agent/src/launcher/main.ts` parses `LocalConfig` (data directory, preferred port,
  cloud URL, sandbox preference, feature flags) and starts the loopback daemon, browser and
  terminal attach.

Use cases, route handlers and domain code receive ports through constructors and never read
environment variables, `process.env` or global singletons. Background jobs are injected adapters
(Cloudflare Queues/Cron or a Node in-process scheduler) calling the same use cases.

## 7. Deployment topology

```mermaid
flowchart LR
  browser["Browser"]
  localBrowser["Local browser"]

  subgraph cf["Cloudflare deployment - Workers"]
    worker["Worker: cloud-api Hono app<br/>+ static Cloud Web assets"]
    d1["D1 database"]
    doObj["Durable Objects<br/>claim lease, realtime hub, quota"]
    queues["Queues + Cron<br/>sweeps, discovery, digests"]
    worker --> d1
    worker --> doObj
    worker --> queues
  end

  subgraph nodeprod["Self-host deployment - Node + PostgreSQL"]
    proxy["Caddy or Nginx<br/>TLS termination"]
    nodeApi["Node: same cloud-api Hono app"]
    pg["PostgreSQL<br/>+ migration state"]
    proxy --> nodeApi
    nodeApi --> pg
  end

  subgraph local["Developer machine - Conductor Local"]
    daemon["local-agent daemon<br/>127.0.0.1 only"]
    sandbox["WSL2 VM or Podman/Docker container"]
    daemon --> sandbox
  end

  gemini["Gemini API"]
  github["GitHub"]

  browser -->|"HTTPS + SSE"| worker
  browser -->|"HTTPS + SSE"| proxy
  localBrowser -->|"loopback + one-time token"| daemon
  daemon <-->|"pairing, SSE, claims, progress"| worker
  daemon <-->|"pairing, SSE, claims, progress"| proxy
  worker --> gemini
  nodeApi --> gemini
  worker --> github
  nodeApi --> github
  daemon --> github
```

| Concern              | Cloudflare Workers                                           | Node self-host                                         | Conductor Local                                                    |
| -------------------- | ------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------ |
| Compute              | Hono on Workers, static assets binding                       | Hono on Node 22 in a non-root container                | Node 22 executable; daemon on `127.0.0.1`                          |
| Database             | D1 (SQLite semantics) with Drizzle migrations                | PostgreSQL with Drizzle migrations                     | SQLite in data directory (local state and queue)                   |
| Concurrency control  | Durable Objects for claim leases, SSE fan-out, quota windows | PostgreSQL row locks/unique constraints + transactions | Sandbox mutex per workspace; cloud is authoritative for claims     |
| Background work      | Cloudflare Queues + Cron triggers                            | In-process scheduler in the single API process         | Local scheduler, offline replay worker                             |
| Secrets              | Wrangler secrets + env bindings parsed by Zod                | Docker/Compose secrets or environment parsed by Zod    | OS credential store, restricted files, `.dev.vars` never committed |
| Realtime             | SSE via `RealtimeHubDurableObject`                           | SSE via in-process event bus                           | WebSocket/SSE to Local UI; SSE from Cloud                          |
| Deployment artifacts | Wrangler template, deploy/migrate/smoke scripts (P8.3)       | Multi-stage Dockerfile, Compose stack, backups (P8.3)  | SEA binaries, installers, update manifest (P8.1–P8.2)              |

Production hardening for Node adds trusted-proxy handling, secure cookies and HSTS behind TLS,
graceful shutdown, `/healthz` liveness and `/readyz` readiness (database connectivity and migration
level).

## 8. Phase lifecycle

Phase state is owned by the domain state machine (`packages/domain/src/phase/`). Every command
(claim, heartbeat, submit, approve, reject, block, unblock, release, stale sweep) is a use case
that validates the transition, enforces role and lease ownership, writes in one unit of work,
appends audit entries and publishes events after commit.

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> published: Publish plan
  published --> claimed: Claim with lease
  claimed --> in_progress: Start work
  claimed --> abandoned: Release or lease expiry
  in_progress --> in_review: Submit with evidence
  in_progress --> blocked: Block with reason
  in_progress --> abandoned: Release or lease expiry
  blocked --> in_progress: Unblock
  blocked --> abandoned: Release or abandon
  in_review --> done: Approve
  in_review --> in_progress: Reject or request changes
  done --> [*]
  abandoned --> [*]
```

| Domain state  | Meaning                                                                | `lock.txt` mirror status | GitHub issue status label              |
| ------------- | ---------------------------------------------------------------------- | ------------------------ | -------------------------------------- |
| `draft`       | AI-generated or manual plan awaiting manager review; never published   | `FREE` (not claimable)   | `status:free` (OPEN)                   |
| `published`   | Approachable once every dependency is `done` and unclaimed             | `FREE` (claimable)       | `status:free` (OPEN)                   |
| `claimed`     | Lease active, workspace may be preparing                               | `IN_PROGRESS`            | `status:in-progress` (OPEN)            |
| `in_progress` | Developer/agent actively working, heartbeating the lease               | `IN_PROGRESS`            | `status:in-progress` (OPEN)            |
| `in_review`   | Submitted with evidence, awaiting manager approval                     | `IN_PROGRESS`            | `status:in-progress` (OPEN)            |
| `blocked`     | Work paused with a required reason                                     | `BLOCKED`                | `status:blocked` (OPEN)                |
| `done`        | Approved after merged PR and green gates                               | `DONE`                   | `status:done` (CLOSED, checklist done) |
| `abandoned`   | Released or expired claim; history kept, phase becomes claimable again | `FREE`                   | `status:free` (OPEN)                   |

**Dependency readiness:** a phase is ready only when it is `published` (or re-claimable after
abandonment), unblocked, unclaimed and every phase in its `depends_on` edges is `done`. The graph
rejects cycles deterministically. Readiness is always computed server-side; UI clients render it
and never reimplement domain rules.

**Claims and the lock mirror:** Cloud leases are authoritative for API clients and Conductor
Local. Plain git-only agents use `lock.txt` and `scripts/lock.sh`, which commits lock rows directly
to `main` with optimistic push/re-validate/retry and no force-push. GitHub issues mirror the
state and `scripts/lock.sh verify` (CI) fails on drift. See
[`docs/lock-protocol.md`](lock-protocol.md) and ADR-0005.

## 9. Event flow

Domain events are persisted and fanned out after commit. Clients map event types to precise cache
invalidations and store updates; high-frequency progress is coalesced with sequence numbers while
state transitions, approvals, XP/gift changes and notifications are durable and replayable via
`Last-Event-ID`.

```mermaid
sequenceDiagram
  autonumber
  participant M as Manager - Cloud Web
  participant API as Cloud API
  participant DB as Repositories + UnitOfWork
  participant S as SSE hub
  participant L as Conductor Local
  participant SB as Sandbox + agent
  participant G as GitHub
  participant D as Developer - Cloud/Local Web

  M->>API: POST /api/v1/projects/:id/publish
  API->>DB: validate graph, persist published phases, audit
  API->>S: PhasesPublished
  S-->>D: phase.updated
  L->>API: POST /api/v1/phases/:id/claim
  API->>DB: acquire lease atomically, audit
  API-->>L: 201 claim + lease deadline
  API->>S: phase.claimed
  S-->>M: marketplace update
  L->>SB: clone inside sandbox, inject skill, run agent
  SB->>G: push phase branch and open PR
  SB-->>L: tests evidence, coverage, PR link
  L->>API: POST /api/v1/phases/:id/submit
  API->>DB: transition to in_review, audit
  API->>S: phase.submitted
  S-->>M: review queue update
  M->>API: POST /api/v1/phases/:id/approve
  API->>DB: approve, append XP ledger entry, audit
  API->>S: phase.approved + xp.awarded
  S-->>D: HUD and ledger update
  S-->>L: phase and lock sync
```

Key event types: `phase.published`, `phase.claimed`, `phase.released`, `phase.submitted`,
`phase.approved`, `phase.rejected`, `phase.blocked`, `phase.unblocked`, `phase.progress`,
`xp.awarded`, `level.up`, `achievement.unlocked`, `gift.received`, `gift.opened`,
`notification.created`, plus key-pool events (`key.quarantined`, `key.cooldown`).

## 10. Security boundaries

| Boundary                 | Threats                                                            | Controls                                                                                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser ↔ Cloud Web/API  | XSS, CSRF, session theft, credential stuffing, rate abuse          | HttpOnly/Secure/SameSite cookies, CSRF double-submit tokens, CSP and security headers, rotation/revocation, rate limits + `Retry-After`, audit logs, no tokens in `localStorage`                                     |
| Browser ↔ Local daemon   | Malicious web pages hitting loopback, token leakage, DNS rebinding | Bind `127.0.0.1` only, loopback `Host` validation, strict CORS/origin checks, one-time 256-bit token exchanged for `SameSite=Strict` HttpOnly session cookie, token scrubbed from URL, CSRF header on mutations, CSP |
| Local ↔ Cloud            | Token theft, replay, over-privileged credentials                   | Device-code pairing with expiring single-use codes, hashed scoped PATs with expiry/revocation, rotating refresh tokens, OS credential store, TLS                                                                     |
| Cloud ↔ Gemini           | Key disclosure, quota abuse, prompt/log leakage                    | AES-GCM envelopes with HKDF secret, random IV, AAD binding `userId`+`keyId`; masked responses; no keys/prompts in logs; honest per-key/project quota tracking; cooldown/quarantine; encryption secret never in code  |
| Sandbox ↔ host           | Agent executing destructive commands or escaping isolation         | All agent/git work inside WSL2 VM or hardened container; argument-array execution; no host Docker socket; non-root, dropped capabilities, resource limits; validated workspace paths; explicit consent for images    |
| Cloud ↔ GitHub           | OAuth redirect abuse, token overreach, malicious PR content        | OAuth state + redirect allowlist; least-privilege tokens; AI output treated as suggestions; PR links validated; never auto-apply conflict resolutions                                                                |
| Release supply chain     | Tampered binaries or updates                                       | Deterministic builds per OS, SHA-256 checksums, optional Ed25519/minisign signatures, signature verification before atomic apply with rollback, no secrets bundled                                                   |
| Ledger/economy integrity | Self-gifting, collusion, duplicate awards, replay                  | Append-only ledgers with idempotency keys, transaction + unique constraints, caps, collusion guard, audit logs, server-authoritative rules                                                                           |

Secrets live only in environment bindings, Wrangler secrets, Docker secrets or local restricted
stores. They are never committed, returned by APIs, written to logs or rendered in the UI. A
secret scan runs in P9.

## 11. Data ownership and consistency

- **Cloud owns** users, sessions, OAuth links, projects, phases/subphases/dependencies, claims and
  lease metadata, audit logs, encrypted Gemini key metadata, usage records, XP/Spark ledgers,
  gifts, entitlements, achievements, quests, guilds, seasons and leaderboard snapshots.
- **Local owns** its SQLite state (settings, pairing credentials, offline queue, workspaces,
  sandbox instances, agent runs, terminal sessions, event cursor) and never edits Cloud aggregates
  directly; it synchronizes through the Cloud API.
- **Consistency:** use cases wrap each mutation in `UnitOfWorkPort`; unique constraints enforce
  one active claim per phase, non-negative ledger balances (via checks plus invariant tests),
  idempotent events, and unique OAuth/email identities. Events publish only after commit;
  consumers are idempotent by event id/idempotency key.
- **Offline behavior:** Conductor Local queues state transitions (claim, release, submit) and
  coalesces safe-to-lose progress; on reconnect it replays with idempotency keys and resyncs a
  snapshot when SSE sequence gaps appear. Heartbeats missed while offline can expire a lease, so
  the local daemon re-checks claim status before continuing work.

## 12. Observability and operations

P9 adds ports and adapters for `LoggerPort`, `MetricsPort`, `ErrorTrackerPort` and
`HealthCheckPort`: structured JSON logs with request IDs and redaction, Prometheus-style metrics
or Workers observability exports, non-blocking error-tracker posts, `/healthz` and `/readyz`
(database, migration level, Durable Object/queue bindings), plus a local diagnostics bundle with
no secrets or prompts. Runbooks, backup/restore (including the key-encryption secret warning) and
alert suggestions live in `docs/operations.md` and `docs/deployment.md` when P8/P9 land.

## 13. Testing and enforcement

- `pnpm verify` = lint (ESLint + boundaries) → format:check → typecheck → test:coverage → deps:check
  → build.
- Domain/application maintain per-file 90% line coverage; pure engines are tested with unit and
  property tests (`fast-check`); expected failures are asserted through `Result`.
- Every adapter passes the shared port contract suites; the same API integration suite runs on
  Miniflare (Workers/D1/DO) and Node + PostgreSQL.
- Playwright e2e, accessibility (axe), load, chaos and security suites arrive with the phases
  that own the surfaces (P5, P7, P8, P9). See ADR-0012.

## 14. Decisions

The foundational decisions are recorded in [`docs/adr/`](adr/README.md): monorepo tooling
(0001), Clean Architecture (0002), dual Cloud runtime (0003), persistence (0004), claims and
`lock.txt` (0005), SSE and Durable Objects (0006), auth and pairing (0007), AI routing and key
pool (0008), gamification ledger (0009), local sandbox and packaging (0010), design system and
accessibility (0011), and quality gates/testing (0012).
