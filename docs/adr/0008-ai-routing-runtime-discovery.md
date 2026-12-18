# ADR-0008: AI routing, runtime model discovery and the encrypted key pool

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P3

## Context

All AI features — phase generation, subphase expansion, plan review, issue text, conflict
explanation and quest generation — use Google Gemini through its official SDK. Provider model
names and IDs change over time and depend on the account/API key; hard-coding guessed strings
would break silently or route work to the wrong model. At bootstrap the official Gemini model-list
documentation was unreachable from the environment (HTTP 403) and the agent runtime catalog had
no Google provider, so no authoritative model IDs could be verified. In addition, hosted AI should
not depend on a single server-owned key: users may opt in with their own free-tier Gemini keys,
which are sensitive secrets and share quota when they belong to the same Google Cloud project.
Free-tier quotas are rate limits (RPM/RPD/TPM) that must be respected honestly, not evaded.

## Decision

**Single gateway and runtime model discovery:**

- Every call to Gemini goes through `LlmPort` owned by the application layer and implemented in
  `packages/ai-engine`. The `@google/genai` SDK is imported only inside
  `packages/ai-engine/src/gemini/**`.
- Callers request a **logical model key or task** (for example the logical registry targets in
  the routing table), never a provider model ID. Logical keys are stable product names, not
  provider IDs.
- `ModelRegistry` is populated at runtime by `ModelCatalogPort` / `GeminiModelCatalog`, which calls
  the provider's model-list endpoint with a valid credential at startup and daily through an
  idempotent job. `ModelMatcher` normalizes provider display names/IDs conservatively and marks
  each logical target `available` or `unavailable` with a reason; ambiguous or missing entries are
  unavailable.
- `RoutingStrategy` maps each task to ordered logical candidates and fallbacks (see the routing
  table in P3.1). If no candidate is available it returns a typed `NoModelAvailable` error.
- **No concrete Gemini model IDs are hard-coded in source, prompts, configuration defaults,
  tests, fixtures or documentation as authoritative values.** Tests use synthetic IDs with the
  same shape. Before P3 implementation starts, the agent must re-check the official Gemini docs;
  implementation depends on the discovered model catalog, not on strings copied at bootstrap.
- AI failures degrade gracefully: a missing key, unavailable model or provider outage returns
  typed errors (`quota_exhausted`, `provider_unavailable`) and the API/UI explain the state;
  deterministic fallbacks (e.g. quest templates) are used where specified.

**Resilient request pipeline (`ResilientLlmClient` decorators, outer to inner):**

1. usage logging → 2. structured-output validation with **exactly one** repair retry → 3. fallback
   across routed candidates → 4. retry/backoff → 5. key rotation with cooldown/circuit breaker →
2. timeout → 7. raw Gemini adapter. Prompt/response content and keys are never logged; usage
   records keep user, key id, logical and resolved model, tokens, latency, outcome and request id.

**Opt-in encrypted key pool:**

- Keys are opt-in per user; no pool usage unless the user adds a key. The UI states clearly that
  keys belong to the user, are subject to Google's terms and free-tier limits, and that Conductor
  does not attempt to bypass quotas.
- Keys are encrypted at rest with **AES-GCM via Web Crypto**: random 96-bit IV per encryption,
  key derived with HKDF from a versioned server secret, AAD binding `userId` and `keyId`, versioned
  envelope enabling secret rotation. Plaintext keys exist only transiently during validation/use
  and are never returned, logged, rendered, cached or placed in URLs. Only a masked tail and
  metadata are returned.
- Quota windows (RPM, RPD, TPM) are tracked per key and resolved provider model with atomic
  `consume/check` semantics (`KeyQuotaStorePort`: Durable Objects on Workers, Postgres on Node).
  An optional `projectLabel` groups keys so quota health honestly warns that keys in the same
  Google Cloud project share quota.
- `KeySelectionStrategy` (default round-robin then least-recently-used; alternative LRU) skips
  exhausted, cooling-down and quarantined keys. `CooldownPolicy` honors `Retry-After` (seconds or
  HTTP date) and otherwise uses exponential backoff with jitter. `CircuitBreaker` opens on
  consecutive transient failures, probes half-open, closes on success. Invalid keys (401/403) are
  quarantined immediately and the owner is notified.
- `QuotaHealth` DTO exposes per key/project/model status, remaining estimates, reset times and
  project-group warnings without exposing key material.

## Consequences

### Positive

- The product adapts to the provider's real model catalog without code changes.
- Users keep control of their own keys; encryption, grouping and health displays are honest.
- Failure handling is composable and testable through decorators and ports.
- Unit/CI tests never need live Gemini credentials.

### Negative / costs

- Model availability can differ between environments; error paths and UI must handle
  "unavailable" states gracefully.
- Runtime discovery must be scheduled and monitored; stale catalogs are an operational concern.
- Key pool management (encryption, quotas, cooldowns, project grouping) is significant complexity
  and requires careful concurrency and security tests.
- Losing the server key-encryption secret makes stored keys unrecoverable; this must be documented
  in deployment runbooks (P8/P9).

## Alternatives considered

- **Hard-code model IDs** — rejected; unverifiable at bootstrap, stale as providers change models.
- **Single server-owned Gemini key** — rejected; violates free-tier consent/terms expectations,
  creates a shared bottleneck and a high-value secret.
- **Proxy/gateway service (LiteLLM and similar)** — extra infrastructure and another place for
  secrets; not needed for a single provider behind `LlmPort`.
- **Calling the SDK directly from services** — breaks the single-gateway rule, bypasses quotas,
  encryption and logging.
- **Quota evasion (key rotation tricks, retry storms)** — rejected; Conductor respects provider
  limits and surfaces honest health instead.

## Compliance and verification

- Architecture test/lint: `@google/genai` imports exist only under `packages/ai-engine/src/gemini/`.
- Catalog/matcher/routing unit tests with fake catalogs and synthetic model names; no live API in
  unit or CI tests.
- Crypto tests: AES-GCM round trip, tamper detection, wrong AAD, IV uniqueness, rotation;
  encryption tests use fixed vectors/fakes.
- Key pool tests: Retry-After seconds/date, window rollover with FakeClock, selection fairness,
  exhaustion, project-group grouping, circuit breaker transitions, quarantine and notification.
- Integration tests with `FakeLlm` cover the decorator stack, repair retry, fallback and API
  error mapping; P9 chaos tests inject the full provider-fault matrix.
- Key handling tests verify keys never appear in logs, responses, URLs, storage buckets or
  rendered DOM after submission.

## Links

- [`docs/phases/P3-ai-engine.md`](../phases/P3-ai-engine.md)
- [`docs/design-system.md`](../design-system.md)
- [ADR-0003](0003-dual-runtime-cloud-api.md)
- [ADR-0007](0007-auth-sessions-pat-pairing.md)
