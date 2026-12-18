---
id: P3
title: AI engine and key pool
slug: ai-engine
depends_on: [P1, P2]
---

# P3 — AI engine and key pool

## Goal

Put all Gemini access behind `LlmPort`, resolve provider model IDs at runtime instead of hard-coding them, and build a transparent, opt-in, rate-aware free-tier key pool with resilient routing. Prompts and AI services turn project briefs into dependency-aware phases, help review plans and explain merge conflicts, with all testing done against fakes and golden files — never live API calls in unit tests.

## Dependencies

- Blocked by P1 (ports, Result, fakes) and P2 (Cloud API wiring for P3.5).

## Subphases

### P3.1 Gemini adapter, logical model registry and routing strategy

**Goal.** Provide the only place in the codebase that imports the official Google Gen AI SDK, behind `LlmPort`, with logical model names resolved from the provider's model list at runtime.

**Files/packages touched**

- `packages/ai-engine/src/gemini/` (`gemini-llm-adapter.ts`, `gemini-model-catalog.ts`, `sdk-loader.ts`)
- `packages/ai-engine/src/models/` (`logical-model.ts`, `model-registry.ts`, `model-matcher.ts`, `routing-strategy.ts`, `routing-table.ts`)
- `packages/ai-engine/src/errors.ts`, `packages/ai-engine/test/`
- `packages/ai-engine/package.json` (add `@google/genai`, `zod`; no SDK import outside `packages/ai-engine/src/gemini/`)

**Interfaces to create**

- `LogicalModel = 'lite' | 'flash-3.5' | 'flash-3.6' | 'flash-3.8' | 'hydrogen'`; display labels match the targets in section 6 of the brief (Gemini 3.5 Flash-Lite, Gemini 3.5 Flash, Gemini 3.6 Flash, Gemini 3.8 Flash, Gemini 4 Hydrogen).
- `ModelRegistry`:
  - `resolve(logical): Result<ResolvedModel, ModelUnavailable>` — never returns a guessed ID; only IDs returned by the provider list and matched by the conservative matcher.
  - `available(): ResolvedModel[]`, `refresh(catalog): void`, `isAvailable(logical)`, `logicalForTask(task)`.
  - `ResolvedModel { logical, providerModelId, displayName, freeTierEligible, discoveredAt }`.
- `ModelCatalogPort` (`listModels(): Promise<Result<ProviderModel[], UpstreamError>>`) with `GeminiModelCatalog` adapter using the official SDK's model-list endpoint.
- `ModelMatcher`: normalizes provider display names/IDs (case, whitespace, separators) and matches each logical target strictly; ambiguous or missing entries stay unavailable with a reason. No substring wildcard that could route to a wrong model.
- `RoutingStrategy` (Strategy pattern): `route(task: LlmTask, registry): Result<ResolvedModel[], NoModelAvailable>` using the routing table:
  - `classify | title | summarize | tag` → preferred `lite`, fallback `[flash-3.5]`.
  - `subphase-expand | issue-text` → preferred `flash-3.5` then `flash-3.6`, fallback `[flash-3.8]`.
  - `phase-decompose | plan-review` → preferred `flash-3.8` then `hydrogen`, fallback `[flash-3.6]`.
  - `merge-conflict | conflict-resolution` → preferred `hydrogen`, fallback `[flash-3.8]`.
  - Returns an ordered candidate list filtering unavailable logical models; if empty returns typed error.
- `LlmRequest`/`LlmResponse` types on `LlmPort`: task, logical model preference/route, messages/prompt reference, response schema name, timeout, cancellation signal, metadata (userId, keyId/project label for usage, requestId); never accepts raw provider model IDs from callers.
- `GeminiLlmAdapter`: maps `LlmRequest` to the SDK call with the registry-resolved ID, returns structured text/usage/token counts, normalizes SDK errors to provider-neutral codes (`quota_exceeded`, `invalid_key`, `rate_limited`, `timeout`, `cancelled`, `invalid_request`, `upstream_unavailable`), and passes `Retry-After` metadata.
- Discovery job contract: `ModelDiscoveryService.refresh()` runs at API startup and daily (scheduler/queue), records last refresh time and availability reasons; business code reads only the registry.

**Tasks**

1. Add the official SDK dependency; isolate every import in `gemini/` and wrap it with the adapter (lazy import acceptable for Worker bundle size if documented).
2. Implement `GeminiModelCatalog` calling the provider's model-list endpoint with the supplied key/credential; if no key is available, registry marks models unavailable with a clear reason and the API still starts.
3. Implement conservative `ModelMatcher` + `ModelRegistry` and the routing strategy table as data. Do not hard-code concrete provider model IDs anywhere in source, prompts, config defaults or tests for business routing; test fixtures use synthetic IDs with the same shape.
4. Add fakes for catalog/registry tests; never call the live API in unit/CI tests.
5. Emit structured, redacted logs for discovery results and routing decisions (logical names + availability, never keys).

**Tests required**

- Unit: matcher accepts exact/separator-normalized names and rejects unknown/ambiguous names; registry marks absent models unavailable; routing falls back correctly for every task row and returns `NoModelAvailable` when none.
- Golden: routing decision table snapshots.
- Adapter contract: `GeminiLlmAdapter` satisfies `LlmContract` with mocked SDK transport (no network); error mapping table; cancellation/timeout behavior.
- Security/architecture: only `packages/ai-engine/src/gemini/**` may import `@google/genai` (lint rule/test).

**Definition of done**

- [ ] `LlmPort` has a Gemini adapter that is the sole SDK caller.
- [ ] Model registry resolves IDs only from provider discovery; routing table matches section 6 and has tests.
- [ ] Startup/daily discovery is wired as a job interface and fails gracefully without keys or network.

### P3.2 Opt-in encrypted key pool, quota health and key selection

**Goal.** Let each user add their own free Gemini keys safely, encrypt them at rest, track per-key/per-model quotas honestly, and select usable keys with cooldown, circuit breaking and quarantine.

**Files/packages touched**

- `packages/application/src/ports/` (`GeminiKeyRepository`, `KeyEncryptionPort`, `KeyQuotaStorePort`, `KeyUsageRepository`)
- `packages/ai-engine/src/keys/` (`key-pool-service.ts`, `key-selection-strategy.ts`, `quota-window.ts`, `cooldown-policy.ts`, `circuit-breaker.ts`, `key-masking.ts`, `project-group.ts`)
- `packages/ai-engine/src/keys/encryption/` (`webcrypto-aes-gcm.ts`, `key-derivation.ts`)
- `apps/cloud-api/src/adapters/keys/` (DO quota store, DB quota store, repositories, encryption wiring; keys API routes in P3.5)
- `packages/ai-engine/test/keys/`, `apps/cloud-api/test/keys/`

**Interfaces to create**

- `GeminiKeyRepository`: store/get/list/delete per user; stores `id`, `userId`, `label`, optional `projectLabel`, `encryptedKey` envelope, `maskedTail`, `status` (`active | cooldown | quarantined | disabled`), `createdAt`, `lastUsedAt`, `lastValidatedAt`; never returns plaintext to callers except the pool service via `KeyEncryptionPort.decrypt`.
- `KeyEncryptionPort`: `encrypt(plaintext, aad): EncryptedEnvelope` / `decrypt(envelope, aad)` using AES-GCM (Web Crypto) with key material derived from a server secret; envelope carries version, IV, ciphertext, auth tag; AAD binds userId + keyId. Secret rotates via versioned envelope; never stored in repo/DB/logs.
- `KeyQuotaStorePort`: sliding windows per key + model for requests per minute, requests per day and tokens per minute; atomic `consume/check` semantics. Workers adapter uses Durable Objects; Node adapter uses Postgres/in-memory for tests. Windows keyed by resolved provider model.
- `KeySelectionStrategy` (Strategy pattern): default `RoundRobinThenLeastRecentlyUsed` skipping exhausted/cooldown/quarantined keys; alternative `LeastRecentlyUsed`, deterministic round-robin cursor; injectable via composition. Keys grouped by optional `projectLabel` so the UI never implies that N keys in one Google project multiply quota.
- `QuotaHealth` DTO per user/project/model: key count, active/cooldown/quarantined, remaining RPM/RPD/TPM estimates, reset times, project group warnings; exposed through API later (P3.5). Never exposes keys.
- `CooldownPolicy`: on HTTP 429/quota errors honor `Retry-After` (seconds or HTTP date), else exponential backoff with jitter; per-key and per-project-group cooldown awareness.
- `CircuitBreaker` (per key, and breaker summary per project group): opens after N consecutive transient failures within a window, half-open probe after cooldown, closes on success; invalid-key errors quarantine immediately and trigger owner notification event.
- `KeyPoolService`: `listCandidates(task, userId?)`, `recordSuccess(keyId, model, usage)`, `recordFailure(keyId, model, error)`, `addKey`, `removeKey`, `health(userId)`. Opt-in per user: no pool usage unless the user explicitly adds/activates keys; documentation and UI state this clearly. Respect provider terms; no attempt to evade quota limits.

**Tasks**

1. Implement AES-GCM encryption via Web Crypto with per-key random 96-bit IV, AAD binding, versioned envelope, and tests for tamper detection/wrong AAD/round trip; derive key with HKDF from typed secret config.
2. Implement encryption at rest in both D1 and Postgres adapters; listing returns only masked tail (e.g., `…AB12`) and metadata; decrypted key never crosses API response boundaries.
3. Implement quota window math (sliding 60s / 24h UTC windows + token buckets for TPM) and both quota store adapters passing a shared contract suite, including atomic concurrent consumption.
4. Implement selection strategy, grouping by `projectLabel`, cooldown math, exponential backoff with jitter (deterministic injectable random port for tests), and circuit breaker state machine.
5. Implement quarantine on invalid keys (`401/403` provider responses) and emit a notification/event to the owner; log metadata only, never key material.
6. Add tests for retry-after parsing, clock injection, window rollover, exhausted-key skipping, concurrent selection and health summaries.

**Tests required**

- Unit: AES-GCM encrypt/decrypt/tamper/wrong-AAD; masking; key validation; quota window rollover (using FakeClock); Retry-After date/seconds; breaker transitions; selection fairness and exhaustion; projectLabel grouping warnings.
- Contract: `KeyQuotaStorePort` suite on in-memory, Durable Object/Miniflare and Postgres adapters; `GeminiKeyRepository` suite on D1 and Postgres.
- Security: no plaintext key in DB rows, logs, events or API serializers (grep/serialization tests); decryption requires matching AAD.
- Integration: add key → select → 429 cooldown → quarantine on invalid → health endpoint reflects states.

**Definition of done**

- [ ] Keys are encrypted at rest with AES-GCM/Web Crypto and only masked tails are returned.
- [ ] Quota windows, project groups, selection, cooldown, backoff, breaker and quarantine are implemented with tests on both runtime adapters.
- [ ] Key pool is opt-in per user, terms-respecting and exposes honest quota health data.

### P3.3 ResilientLlmClient decorator stack

**Goal.** Compose pool selection, retries, fallback, timeout, structured-output validation with one repair retry and usage logging around the raw Gemini adapter using decorators.

**Files/packages touched**

- `packages/ai-engine/src/resilience/` (`resilient-llm-client.ts`, `retry-decorator.ts`, `timeout-decorator.ts`, `fallback-decorator.ts`, `structured-output-decorator.ts`, `usage-logging-decorator.ts`, `key-rotation-decorator.ts`)
- `packages/ai-engine/test/resilience/`
- `packages/testing/src/fakes/fake-llm.ts` enhancements

**Interfaces to create**

- All decorators implement `LlmPort` and take the inner `LlmPort` + explicit dependencies via constructor (Decorator pattern).
- `ResilientLlmClient` composition order (outer → inner): usage logging → structured output validation + repair → fallback across routed candidates → retry/backoff → key rotation/cooldown/circuit breaker → timeout → raw Gemini adapter. Timeout applies per provider attempt; cancellation propagates.
- `StructuredOutputDecorator`: validate provider JSON against the Zod schema named in the request; on invalid output perform exactly one repair retry with a bounded repair prompt carrying the validation errors; on second failure return typed `invalid_structured_output`.
- `FallbackDecorator`: walks the ordered candidate list from `RoutingStrategy`; provider errors classified retryable vs non-retryable; quota errors put that key/model into cooldown before trying next key/model; never retries validation errors blindly.
- `RetryDecorator`: bounded attempts with exponential backoff + jitter for transient network/5xx/timeouts; respects `Retry-After`; never retries caller cancellation or invalid requests.
- `UsageLoggingDecorator`: records usage (user, keyId, project label, logical model, resolved model ID, input/output tokens, latency, outcome, requestId) to `LlmUsageRepository`; redacts prompts/keys.
- `LlmUsage` records exposed for quota accounting and UI health.

**Tasks**

1. Implement each decorator independently with one concern and unit tests using scripted fake inner clients.
2. Build a factory `createResilientLlmClient(deps)` wiring the order above with injected clock/random/id/logging ports.
3. Implement the repair retry prompt and strict validation, including schema-path errors; ensure the repair request counts toward usage/retries and is bounded.
4. Route key rotation through `KeyPoolService`; translate provider failures into cooldowns/quarantine/breaker updates.
5. Ensure no prompt containing user data is logged by default; metadata-only logging with explicit debug opt-in redaction.
6. Test all fallback paths: primary unavailable, key exhausted, 429, invalid structured output twice, timeouts, cancellations, all keys exhausted.

**Tests required**

- Unit per decorator and composed client scenarios using `FakeLlm`, `FakeClock` and deterministic jitter.
- Contract: composed client satisfies `LlmContract` and never throws for expected errors.
- Usage logging tests: correct counts/latency/outcome recorded once per provider attempt; secrets/prompt bodies absent.
- Timeout/cancellation: no leaked timers/promises; exactly one repair retry; fallback does not repeat non-retryable errors.

**Definition of done**

- [ ] Composed `ResilientLlmClient` handles pool selection, retries, fallback, timeouts, structured validation + one repair retry and usage logging.
- [ ] All failure scenarios have tests; no live API calls in tests.
- [ ] Usage records and key state transitions are emitted for quota health/audit.

### P3.4 Versioned prompts and AI services

**Goal.** Implement every Gemini-backed product capability as a small, testable service with versioned prompt templates and golden tests against `FakeLlm`.

**Files/packages touched**

- `packages/ai-engine/src/prompts/` (`registry.ts`, `templates/*.md` or `.txt` with frontmatter `id`, `version`, `schema`, `changelog`)
- `packages/ai-engine/src/services/` (`phase-generator.ts`, `phase-regenerator.ts`, `difficulty-estimator.ts`, `conflict-explainer.ts`, `duplicate-detector.ts`, `digest-writer.ts`, `progress-summarizer.ts`, `quest-generator.ts` contract for P4)
- `packages/ai-engine/test/services/`, `packages/ai-engine/test/prompts/golden/`

**Interfaces to create**

- `PromptRegistry`: loads prompt templates by `task`, `version`; renders with typed variables; returns template id/version/hash for audit/usage. Prompts are versioned files, never inline template strings in services.
- `PhaseGenerator.generate({ projectBrief, repoUrl?, budget?, constraints? }): Promise<Result<GeneratedPlan, AiError>>` — output includes phases with title, goal, subphases, dependency edges, acceptance criteria, estimated difficulty/XP rationale; validates dependency graph acyclicity using the domain graph; fallback/repair handled by client.
- `PhaseRegenerator` (regenerate one phase or split a phase into dependency-linked parts preserving existing IDs/edges where required).
- `DifficultyEstimator` (difficulty score + XP estimate inputs for P4 rules; ranges validated).
- `ConflictExplainer` — inputs: base/ours/theirs snippets, file paths, commit context; outputs explanation + proposed resolutions with unified diff; explicitly marked suggestion only, never auto-applied; bounded input size and secret redaction.
- `DuplicateDetector` — compares candidate phases against existing phases and returns possible duplicates with reasons (suggestion for manager review).
- `DigestWriter` and `ProgressSummarizer` — daily manager/developer digests and manager-facing summaries from structured progress data.
- P4 hand-off: `QuestGenerator` interface/template for weekly quests generated from open phases (implemented/wired in P4).

**Tasks**

1. Create prompt template files with metadata and changelog; render via `PromptRegistry` with strict variable schemas.
2. Implement each service against `LlmPort` only using logical tasks (`phase-decompose`, `subphase-expand`, `classify`, `merge-conflict`, `summarize`, etc.) and Zod-validated response schemas.
3. Ensure phase generation groups dependent subphases into phases, outputs acceptance criteria per phase, supports caller-provided repo context, and rejects cycles/empty plans with typed errors.
4. Add size limits/truncation policies for repository diffs and briefs; never send secrets or full env; include injection-resistant delimiters/instructions for untrusted code snippets.
5. Add golden tests: deterministic fixture input + `FakeLlm` output JSON → stable rendered prompt snapshot and validated service result; failure cases (invalid JSON, cycles, unavailable models) tested.
6. Document prompt versioning/change process in ADR/README and ensure version changes trigger golden review.

**Tests required**

- Golden: prompt rendering snapshots per template/version and service outputs for representative fixtures (small web app, bugfix, refactor, multi-service project).
- Unit: schema validation failures, cycle rejection, dependency-aware grouping, split preserves edges, conflict explanation includes diff and never applies changes, duplicate detection returns reasons, digest summarization.
- Safety: oversized inputs are truncated with markers; redaction removes configured secret patterns; untrusted code is delimited.
- No network: all tests use `FakeLlm`; no live API calls.

**Definition of done**

- [ ] All listed services and prompt templates exist, versioned and golden-tested.
- [ ] Phase generation produces dependency-aware plans with acceptance criteria and rejects invalid graphs.
- [ ] Conflict resolution is suggestion-only and always presented with a diff.

### P3.5 Cloud API wiring: key management, AI endpoints, jobs and quota health

**Goal.** Expose the AI engine through authenticated Cloud API routes and background jobs, with user-visible key/quota health and safe failure behaviour.

**Files/packages touched**

- `apps/cloud-api/src/http/routes/keys.ts`, `ai.ts`, `prompts`-related routes
- `apps/cloud-api/src/composition/` (AI/registry/pool wiring per runtime)
- `apps/cloud-api/src/adapters/jobs/` (model discovery, quota reset, digest jobs)
- `apps/cloud-api/src/http/routes/audit.ts` (key usage audit filters)
- `apps/cloud-api/test/ai/`, `apps/cloud-api/test/integration/`

**Interfaces to create**

- Key routes (user-owned):
  - `GET /api/v1/me/gemini-keys` → masked metadata + status + health summary.
  - `POST /api/v1/me/gemini-keys` → validate input (key format, label, optional `projectLabel`), test optionally, encrypt and store; never echo key.
  - `DELETE /api/v1/me/gemini-keys/:id` → revoke/delete encrypted key; record audit.
  - `POST /api/v1/me/gemini-keys/:id/validate` → optional live validation (rate-limited, audited, uses supplied key only after consent).
  - `GET /api/v1/me/quota-health` → per-key/project/model health with honest project-group warnings and reset times.
- AI routes (role/scope checked, rate-limited, usage-metered):
  - `POST /api/v1/ai/projects/:id/generate-phases` (manager; writes a draft plan for review — never auto-publishes).
  - `POST /api/v1/ai/phases/:id/regenerate` and `/split` (manager, project scope).
  - `POST /api/v1/phases/:id/conflict-explain` (developer/manager with access; returns explanation + diff suggestion, never mutates repo/claim).
  - `POST /api/v1/ai/projects/:id/duplicate-check` (suggestion list).
  - `GET /api/v1/ai/quota-health` alias or reuse `/me/quota-health`; usage endpoint for user.
- Jobs: `ModelDiscoveryJob` (startup + daily), `QuotaWindowMaintenanceJob` (daily cleanup/summary), `DigestJob` (daily per opt-in), via Cloudflare Queues/Cron adapters and Node scheduler adapter; idempotent handlers.
- Events/audit: key added/deleted/validated/quarantined, AI generation requested/completed/failed, model discovery refresh; no secrets/prompts logged.
- Tests toggle for provider adapters: production `ResilientLlmClient`; integration tests use `FakeLlm` injected through composition (never real keys in CI).

**Tasks**

1. Wire key repository/encryption/quota store/pool/resilient client/registry/services in each runtime composition root using typed config (encryption secret required at boot if key features enabled; boot fails clearly otherwise).
2. Implement routes with Zod validation, owner checks, rate limiting and audit logging; validate/parse phase generation outputs through domain dependency graph before saving drafts.
3. Implement jobs and scheduler registration; discovery runs at startup without blocking readiness if provider unreachable and marks stale timestamps.
4. Add quota health DTO mapping and OpenAPI docs; ensure no secret or prompt leakage in responses/logs.
5. Write API integration tests for key lifecycle, fake-provider generation/conflict flows, quota exhaustion fallbacks and job execution on both runtimes.

**Tests required**

- HTTP/integration: add/list/delete key (masked responses only), authorization isolation between users, quota health shape, AI endpoints with `FakeLlm` (success, invalid structured output repaired once, all keys exhausted → typed 503/429), conflict explanation suggestion response.
- Job tests: discovery refresh at startup/daily; idempotent re-run; digest output saved/emailed through `NotifierPort`.
- Audit: key and AI actions recorded with actor/requestId, no secret fields.
- OpenAPI drift and rate-limit tests for new routes.

**Definition of done**

- [ ] All AI/key endpoints and jobs are wired and tested on D1/DO and Node/Postgres compositions.
- [ ] Quota health honestly reflects key/project/model state; no plaintext keys leak anywhere.
- [ ] AI features use only the resilient client and logical model registry.

## Phase definition of done

- [ ] P3.1–P3.5 complete and ticked on the P3 issue.
- [ ] No SDK/model-ID hard-coding outside the registry/catalog adapter; no live API calls in unit tests.
- [ ] Key pool tests cover encryption at rest, concurrency, cooldown, circuit breaking, quarantine and quota health.
- [ ] All quality gates and CI pass; ADRs updated; PR merged, `lock.txt` DONE and issue closed.
