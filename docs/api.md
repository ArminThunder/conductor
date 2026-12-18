# Conductor API notes

This document records the contract-first API conventions shared by Cloud Web, Conductor Local,
CLI tools and the generated OpenAPI document. Concrete request/response schemas live in
`@conductor/contracts`; each phase that adds routes updates the schemas, the OpenAPI generator and
the drift test. When this note and an accepted schema disagree, the schema and OpenAPI artifact
win until this document is updated in the same PR.

## 1. Conventions

- **Base path:** `https://<cloud-host>/api/v1`. Cloud Web uses same-origin requests.
- **Content type:** `application/json; charset=utf-8` for requests and responses; SSE uses
  `text/event-stream`.
- **Schemas:** every request (path, query, headers where relevant, body) and response is defined
  with Zod in `@conductor/contracts`. Objects are `.strict()` — unknown fields are rejected with
  `400 validation_failed`. Strings and arrays have explicit length/size bounds.
- **Formats:** IDs are opaque strings (UUID/ULID format validated by contracts, branded in domain);
  timestamps are ISO-8601 UTC with `Z`; XP and Sparks are non-negative safe integers; event
  payloads carry `schemaVersion`.
- **Request tracing:** every request receives or propagates `X-Request-Id`; the same id appears in
  the error envelope, structured logs and audit entries as `requestId`.
- **Caching:** authenticated API responses use `Cache-Control: no-store`. Static assets are
  immutable hashed files except the HTML shell.
- **OpenAPI:** the document is generated from contracts and route metadata, committed as
  `openapi.json` and served at `GET /api/v1/openapi.json`. CI fails on drift. OpenAPI 3.1 is the
  reference for request/response shapes.
- **Versioning:** `/api/v1` is additive where possible. Removing or changing field semantics
  requires a new version (`/api/v2`) or a documented deprecation window with both fields present.
  Event envelopes carry `schemaVersion`; clients ignore unknown event types.

## 2. Error envelope

All non-2xx responses use one shape:

```json
{
  "error": {
    "code": "claim_conflict",
    "message": "Phase is already claimed.",
    "details": [{ "path": "phaseId", "message": "Claimed by another developer." }],
    "requestId": "req_01H..."
  }
}
```

`message` is safe to show to users and never contains stack traces, SQL, secrets, provider
payloads or key material. `details` is optional and used mainly for validation issues.

| HTTP    | Error code             | Meaning                                                                 |
| ------- | ---------------------- | ----------------------------------------------------------------------- |
| 400     | `validation_failed`    | Zod validation failed (unknown fields, bad formats, bounds)             |
| 401     | `unauthenticated`      | Missing/expired/invalid session, bearer token or local token exchange   |
| 403     | `forbidden`            | Authenticated but role, scope or ownership does not allow the action    |
| 404     | `not_found`            | Resource does not exist or is not visible to the caller                 |
| 409     | `conflict`             | Generic uniqueness/idempotency conflict                                 |
| 409     | `claim_conflict`       | Another active claim exists for the phase                               |
| 409     | `lease_expired`        | Heartbeat/submit attempted without an active lease                      |
| 409     | `invalid_transition`   | Domain state machine forbids the requested transition                   |
| 409     | `dependency_not_ready` | Claim attempted before every dependency is `done`                       |
| 422     | `validation_failed`    | Semantically invalid domain input (use 400 unless the route specifies)  |
| 429     | `rate_limited`         | Too many requests; `Retry-After` header is present                      |
| 429/503 | `quota_exhausted`      | No usable AI key/quota remains (honest project-group/quota state)       |
| 503     | `provider_unavailable` | Upstream AI/GitHub provider unavailable or timed out                    |
| 500     | `internal_error`       | Unexpected failure; details are logged with `requestId`, never returned |

Claim, lease and transition errors from the API include the current safe state when helpful and
are audit-logged where security-relevant.

## 3. Authentication and authorization

- **Cloud Web / browsers:** server-side session identified by an `HttpOnly`, `Secure`,
  `SameSite=Lax` cookie. State-changing requests authenticated by cookie must send the CSRF token
  in `X-CSRF-Token`; missing/invalid tokens return `403 forbidden`. Sessions rotate on login and
  privilege change and expire by idle and absolute limits.
- **Conductor Local / CLI:** `Authorization: Bearer <access-token>` obtained through device-code
  pairing (below). Access tokens are short-lived; refresh tokens rotate on use and are stored in
  the OS credential store. Tokens are revocable and scoped to least privilege.
- **Roles:** `manager` and `developer` (with separate-profile semantics on role switch). Route
  handlers call use cases that enforce role, ownership and project visibility; HTTP middleware
  supplies identity only. Developers cannot approve their own work or send gifts; managers cannot
  modify ledgers; users read only their own private data.
- **Pairing flow (device-code style):**
  1. `POST /api/v1/auth/device/start` returns a device code, a human user code, verification URL,
     polling interval and expiry.
  2. The signed-in user approves or denies the code in Cloud Web
     (`POST /api/v1/auth/device/approve`).
  3. The local client polls `POST /api/v1/auth/device/token` at the given interval until it
     receives a short-lived access token and rotating refresh token, or a typed denied/expired
     error. Codes are single-use and rate limited.
- **Local daemon API:** loopback-only (`127.0.0.1`), authenticated by the per-run token exchanged at
  `POST /api/v1/local/auth/exchange` for an `HttpOnly`, `SameSite=Strict` session cookie (plus a
  CSRF header for mutations). Requests with non-loopback `Host` headers or unknown origins are
  rejected. See [ADR-0007](adr/0007-auth-sessions-pat-pairing.md).

## 4. Idempotency, concurrency and rate limits

- **Idempotency:** mutating POST requests that may be retried by clients or replayed by the Local
  offline queue accept `Idempotency-Key` (client-generated opaque string). The server stores the
  key scoped to user + route + resource and replays the original result instead of re-executing.
  Keys are required for claim, submit, release, gift send and AI generation requests; the unique
  constraints back this at the database layer.
- **Concurrency:** claims are serialized through `ClaimLeasePort` (Durable Object per phase on
  Workers, row locks + partial unique index on PostgreSQL). Under concurrent claims exactly one
  request returns `201`; all others return `409 claim_conflict`. Optimistic `version` fields guard
  mutable aggregates.
- **Rate limits** (`RateLimiterPort`), returning `429` with `Retry-After` and code `rate_limited`:
  auth endpoints per IP + email; device pairing start/poll/approve per IP/user; claim/heartbeat
  per user + phase; AI generation per user and key; gifting per user; general API per principal.
  Limits are configured per environment and covered by tests.

## 5. Realtime events

`GET /api/v1/events` is an authenticated SSE stream (cookie with `fetch` credentials or bearer
token). Each event uses:

```text
id: 42
event: phase.claimed
data: {"id":"evt_42","type":"phase.claimed","schemaVersion":1,"createdAt":"2026-12-18T10:15:00Z","data":{...}}
```

- `Last-Event-ID` on reconnect replays missed durable events from the event log within the
  retention window, then resumes live delivery. Very old cursors receive a `resync.required`
  event and clients fetch a fresh snapshot.
- Heartbeat comments are sent every 15 seconds; clients treat missing heartbeats as a connection
  failure and reconnect with exponential backoff.
- Events are filtered per user (private project activity never leaks). High-frequency
  `phase.progress` updates are throttled/coalesced with sequence numbers and may be coalesced
  further; state transitions, approvals, XP/gift events and notifications are durable.
- Event types are versioned in contracts: `phase.published`, `phase.claimed`, `phase.released`,
  `phase.submitted`, `phase.approved`, `phase.rejected`, `phase.blocked`, `phase.unblocked`,
  `phase.progress`, `xp.awarded`, `level.up`, `achievement.unlocked`, `gift.received`,
  `gift.opened`, `notification.created`, `key.cooldown`, `key.quarantined`, and
  `resync.required`.
- Clients dedupe by event `id`; duplicate deliveries must not duplicate toasts or cache updates.

## 6. Endpoint groups by landing phase

### P2.3 — Authentication, sessions, OAuth and tokens

| Method | Path                          | Auth           | Notes                                                        |
| ------ | ----------------------------- | -------------- | ------------------------------------------------------------ |
| POST   | `/auth/register`              | Public         | Email, password, role (`manager \| developer`); rate limited |
| POST   | `/auth/login`                 | Public         | Starts session cookie + CSRF token; rate limited             |
| POST   | `/auth/logout`                | Session        | Revokes session, clears cookie                               |
| GET    | `/auth/session`               | Session/bearer | Current user, role, CSRF bootstrap data                      |
| POST   | `/auth/role`                  | Session        | Switch or select role (audited)                              |
| GET    | `/auth/oauth/github/start`    | Public         | Redirects to GitHub with state validation                    |
| GET    | `/auth/oauth/github/callback` | Public         | Completes OAuth, sets session; allowlisted redirects         |
| POST   | `/auth/device/start`          | Public         | Starts device pairing, returns user code + interval          |
| POST   | `/auth/device/approve`        | Session        | User approves or denies a pairing code                       |
| POST   | `/auth/device/token`          | Public         | Polls pairing; returns access + rotating refresh token       |
| GET    | `/me/tokens`                  | Session/bearer | Lists PATs with prefix/last4, scopes, expiry, last use       |
| POST   | `/me/tokens`                  | Session        | Creates a PAT; secret shown once                             |
| DELETE | `/me/tokens/:id`              | Session        | Revokes token immediately                                    |

### P2.4 — Projects, phases, claims, leases, events and audit

| Method | Path                    | Auth / role                    | Notes                                                            |
| ------ | ----------------------- | ------------------------------ | ---------------------------------------------------------------- |
| POST   | `/projects`             | Manager                        | Brief, repo URL, visibility, Sparks budget                       |
| GET    | `/projects`             | Session                        | Visible projects with pagination                                 |
| GET    | `/projects/:id`         | Owner/member/public visibility | Project detail with phases summary                               |
| PATCH  | `/projects/:id`         | Manager owner                  | Update metadata; optimistic version                              |
| POST   | `/projects/:id/publish` | Manager owner                  | Validates DAG, criteria and drafts; publishes all phases         |
| GET    | `/projects/:id/phases`  | Visible to project viewer      | Phases with status, readiness, dependencies                      |
| GET    | `/phases`               | Session                        | Marketplace query (`status`, `ready`, tags, project, pagination) |
| GET    | `/phases/:id`           | Session / visibility           | Full spec, subphases, dependency neighborhood, lease summary     |
| POST   | `/phases/:id/claim`     | Developer                      | Atomic lease acquire; `201` or `409 claim_conflict`              |
| POST   | `/phases/:id/heartbeat` | Claim owner                    | Renews lease; `409 lease_expired` otherwise                      |
| POST   | `/phases/:id/release`   | Claim owner                    | Releases claim (audited)                                         |
| POST   | `/phases/:id/submit`    | Claim owner                    | Submits evidence + PR link, transitions to `in_review`           |
| POST   | `/phases/:id/approve`   | Manager (project owner)        | Approves reviewed phase, triggers XP ledger entry                |
| POST   | `/phases/:id/reject`    | Manager (project owner)        | Requires reason; transitions `in_review → in_progress`           |
| POST   | `/phases/:id/block`     | Claim owner / manager          | Requires reason; `in_progress → blocked`                         |
| POST   | `/phases/:id/unblock`   | Claim owner / manager          | `blocked → in_progress`                                          |
| GET    | `/events`               | Session/bearer                 | SSE stream (see section 5)                                       |
| GET    | audit log query         | Manager admin/owner            | Filters by actor/action/entity/time with pagination (P2.4)       |

### P3.5 — Gemini keys, quota health and AI services

| Method | Path                               | Auth / role                   | Notes                                                                                  |
| ------ | ---------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------- |
| GET    | `/me/gemini-keys`                  | Session/bearer                | Masked tail, label, `projectLabel`, status, dates; never plaintext                     |
| POST   | `/me/gemini-keys`                  | Session/bearer                | Validates format, encrypts with AES-GCM, stores; response never echoes key             |
| DELETE | `/me/gemini-keys/:id`              | Owner                         | Deletes key + encrypted material; audited                                              |
| POST   | `/me/gemini-keys/:id/validate`     | Owner                         | Optional live validation after consent; rate limited; audited                          |
| GET    | `/me/quota-health`                 | Session/bearer                | Per key/project/model status, remaining estimates, reset times, project-group warnings |
| POST   | `/ai/projects/:id/generate-phases` | Manager owner                 | Writes a draft plan for review — never auto-publishes                                  |
| POST   | `/ai/phases/:id/regenerate`        | Manager owner                 | Regenerates a draft phase                                                              |
| POST   | `/ai/phases/:id/split`             | Manager owner                 | Splits a draft phase into candidates                                                   |
| POST   | `/ai/projects/:id/duplicate-check` | Manager owner                 | Suggests duplicate phases (advisory only)                                              |
| POST   | `/phases/:id/conflict-explain`     | Developer/manager with access | Returns Gemini explanation + suggested diff; never mutates repo/claim                  |
| GET    | `/ai/quota-health`                 | Session/bearer                | Alias/reuse of quota health; usage summary endpoint alongside it                       |

AI endpoints are rate limited and usage-metered. Responses and logs never include prompt text or
key material; when all keys/models are unavailable the API returns a typed `quota_exhausted` or
`provider_unavailable` error with a safe message.

### P4.3 — Gamification, gifts, guilds and profiles

| Method | Path                            | Auth / role               | Notes                                                                             |
| ------ | ------------------------------- | ------------------------- | --------------------------------------------------------------------------------- |
| GET    | `/me/progression`               | Session/bearer            | XP, level, rank, progress to next level, streak, active boost                     |
| GET    | `/me/ledger`                    | Session/bearer            | Paginated read-only XP and Spark ledger entries                                   |
| GET    | `/projects/:id/leaderboard`     | Visible to project viewer | Seasonal ranking with tie-break explanation                                       |
| GET    | `/guilds/:id/leaderboard`       | Guild member / public     | Guild-scoped seasonal ranking                                                     |
| GET    | `/leaderboards/global?season=`  | Session                   | Global seasonal ranking                                                           |
| GET    | `/gifts/catalog`                | Session                   | Versioned catalog (cosmetics, boost, Coffee Break, Spark tip)                     |
| GET    | `/me/gifts`                     | Session/bearer            | Gift inbox with sender, message, opened state                                     |
| POST   | `/gifts/:id/open`               | Recipient                 | Applies entitlement idempotently, emits `gift.opened`                             |
| POST   | `/projects/:id/gifts`           | Manager                   | Sends gift within budget/caps; collusion guard enforced                           |
| GET    | `/me/achievements`              | Session/bearer            | Unlocked/locked achievements with criteria                                        |
| GET    | `/me/quests`                    | Session/bearer            | Weekly quests and progress                                                        |
| GET    | `/me/profile`                   | Session/bearer            | Own profile and opt-in visibility settings                                        |
| GET    | `/profiles/:userId`             | Public if opted in        | Verified work history, XP/rank, manager reputation (public facts)                 |
| —      | `/guilds`, `/quests` management | Session / guild captain   | Directory, create/join/leave, members, quest progress (finalized in P4.3 OpenAPI) |

### P6–P8 — Conductor Local daemon API (loopback only)

Served only on `127.0.0.1` by the local daemon with its own token/session/CSRF/origin checks:

| Method        | Path                                              | Notes                                                                                             |
| ------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| POST          | `/api/v1/local/auth/exchange`                     | One-time token → `HttpOnly`, `SameSite=Strict` session cookie                                     |
| GET           | `/api/v1/local/health`                            | Authenticated health, version and sandbox capability summary                                      |
| GET/POST      | `/api/v1/local/update/status`, `/check`, `/apply` | Signed update manifest check and staged apply (P8.1)                                              |
| WebSocket/SSE | `/api/v1/local/...` realtime and PTY              | Authenticated daemon events, terminal bridge, agent streams                                       |
| —             | VM, agent, key-health and conflict endpoints      | Administer sandboxes, agent runs, proxy quota health, apply confirmed conflict suggestion (P6/P7) |

The local API never binds to a non-loopback interface, rejects foreign `Host` and `Origin`
headers, requires the session plus CSRF header for mutations, and redacts secrets from logs and
diagnostics.

### Platform endpoints (unversioned)

- `GET /healthz` — liveness probe.
- `GET /readyz` — readiness checks (database connectivity, migration level, required bindings).
- `GET /metrics` — Prometheus-style metrics when enabled and token-gated (P9).

## 7. Related documents

- [Architecture](architecture.md)
- [ADR-0005: Claim leases and the `lock.txt` mirror](adr/0005-claim-leases-and-lock-file.md)
- [ADR-0006: Realtime SSE and Durable Objects](adr/0006-realtime-sse-and-durable-objects.md)
- [ADR-0007: Authentication, sessions, PATs and device pairing](adr/0007-auth-sessions-pat-pairing.md)
- [ADR-0008: AI routing, runtime model discovery and the encrypted key pool](adr/0008-ai-routing-runtime-discovery.md)
