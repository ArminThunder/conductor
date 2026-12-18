---
id: P9
title: Hardening and launch
slug: hardening
depends_on: [P8]
---

# P9 — Hardening and launch

## Goal

Prove Conductor is ready for real users: conduct a security review with threat modeling and dependency/secret audits, verify the full end-to-end journeys (manager creates a project, developer claims via local agent, agent completes inside a sandbox, manager approves, XP and gift flow), load-test the API and SSE layer, chaos-test the Gemini key pool and fallback routing, add observability (logs, metrics, error tracking adapters), publish a documentation site with seeded demo data and onboarding, and complete a final polish and launch checklist.

## Dependencies

- Blocked by P8 (packaged Local builds, deployment artifacts and release pipeline).

## Subphases

### P9.1 Security review, audits and threat-model verification

**Goal.** Systematically review the whole system against OWASP ASVS and Conductor-specific risks (key encryption, sandbox escape, lease abuse, auth/session/CSRF, SSRF/prompt injection, supply chain), fix findings and record evidence.

**Files/packages touched**

- `docs/security/` (`threat-model.md`, `asvs-checklist.md`, `key-encryption-review.md`, `sandbox-isolation-review.md`, `pentest-notes.md`, `dependency-audit.md`)
- `scripts/security/` (`audit.sh`, `scan-secrets.sh`, `verify-headers.mjs`)
- Fixes across packages/apps as findings require (each with regression tests)
- `.github/workflows/security.yml` (scheduled + PR checks: `pnpm audit`, secret scan, dependency review, CodeQL if available)

**Interfaces to create**

- Threat model (STRIDE or equivalent) for trust boundaries: browser ↔ Cloud API, Local daemon ↔ browser (loopback), Local ↔ Cloud, Cloud ↔ Gemini, sandbox ↔ host, sandbox ↔ network, release supply chain. Assets: user credentials/sessions, Gemini keys, OAuth secrets, source code/IP, XP/Spark ledger integrity, audit logs.
- ASVS 4.0.3 (or current) Level 2 checklist mapped to implementation/tests with evidence links: auth/session lifecycle, access control matrix, input validation (Zod everywhere), cryptography (PBKDF2 parameters, AES-GCM usage, random sources), error handling/logging (no secrets), data protection, communications (TLS/HSTS/secure cookies), configuration, malicious input (prompt injection/size limits), APIs (rate limits, SSRF, file upload if any), supply chain.
- Secret scanning: check repo + git history (e.g., gitleaks or trufflehog via script/CI) with allowlist; no secrets in build artifacts (P8) and logs (redaction tests).
- Dependency audit: `pnpm audit --prod` triage and remediation or documented risk acceptance; dependency-cruiser/license check; no unmaintained high-risk packages.
- Key encryption review: AES-GCM IV uniqueness, AAD binding (userId+keyId), key derivation (HKDF/secret rotation/versioning), plaintext memory/log/response surfaces, decryption failure behavior, quarantine flow, backup/secret loss documentation; add tests for tamper/wrong-AAD/rotation.
- Sandbox escape review: WSL2/container boundary analysis, mount restrictions (no host docker socket, no sensitive host paths), command injection vectors (argument arrays), resource exhaustion limits, network egress policy, container escape mitigations (non-root, dropped caps, seccomp default, no privileged), WSL distro user separation; document residual risks honestly.
- Auth/session review: CSRF on cookie mutations, fixation/rotation, token hashing/scopes/expiry/revocation, device pairing replay/expiry, OAuth state validation, role/ownership authorization fuzzing (route × role matrix test).
- Release supply chain: least-privilege workflow permissions, pinned actions or accepted version tags, artifact integrity/signing, update signature verification, secret handling in release workflow.
- Automated security tests/CI: secret scan, `pnpm audit` (fail on high/critical with documented allows if needed), header verification script against running API/web (`verify-headers.mjs`: HSTS, CSP, X-Content-Type-Options, Referrer-Policy, frame-ancestors), CSRF/auth matrix regression tests remain green.

**Tasks**

1. Write the threat model and ASVS checklist; map each requirement to tests/code/docs and mark gaps.
2. Run secret scans over history and artifacts; fix or rotate anything found (never commit real secrets in notes).
3. Run dependency audit and update vulnerable packages; document accepted risks with rationale/expiry.
4. Perform focused reviews (key encryption, sandbox isolation, authz matrix fuzzing, prompt injection/size limits for AI prompts, SSRF on URL/project repo/webhooks inputs) and fix findings with regression tests.
5. Verify security headers, cookie flags and CORS on deployed/smoke stacks; add header check script to CI/smoke.
6. Add security workflow (PR dependency/secret checks + scheduled audit) and document responsible disclosure policy + `SECURITY.md`.
7. Record findings, fixes and residual risks in `docs/security/` and update ADRs if design changes.

**Tests required**

- Authz matrix: automated test enumerating protected routes × roles/scopes/owners (allowed/denied) with no unintended access; CSRF rejection on every cookie-authenticated mutation.
- Crypto: AES-GCM tamper/wrong-AAD/IV uniqueness/rotation tests; PBKDF2 parameter verification; token hashing/constant-time comparisons.
- Headers/cookies: `verify-headers.mjs` assertions against smoke stack and component tests for cookie flags.
- Secret scan + dependency audit pass in CI; artifact scan of packaged binaries for embedded test secrets.
- Sandbox: argument-array injection tests, mounts/socket checks, resource limit enforcement tests (contract/fake), documented manual escape-review sign-off.
- AI safety: prompt injection fixtures (instructions in repo code/issue text) do not escape delimiters/change schema; oversized inputs truncated safely.

**Definition of done**

- [ ] Threat model, ASVS checklist, key-encryption review, sandbox-isolation review and dependency audit are documented with evidence.
- [ ] No high/critical vulnerabilities or secrets in repo/history/artifacts; fixes have regression tests.
- [ ] Security workflow runs in CI; `SECURITY.md` and disclosure policy exist.
- [ ] Security headers, cookie flags and authz matrix verified automatically.

### P9.2 Full e2e journeys, load testing and key-pool chaos

**Goal.** Prove the complete product loop works across Cloud, Local, sandboxes and AI fakes, measure capacity and failure behavior under load, and verify the Gemini key pool degrades honestly under chaos.

**Files/packages touched**

- `e2e/` (`journeys/manager-to-developer.spec.ts`, `journeys/local-agent-sandbox.spec.ts`, `fixtures/seed.ts`, `fixtures/ai-fake.ts`, `fixtures/github-fake.ts`)
- `playwright.config.ts` (multi-project/journeys if unified with P5 suite; reuse helpers)
- `scripts/load/` (`k6-http.js` or Node autocannon/artillery script, `sse-load.mjs`, `scenarios/claim-storm.js`)
- `packages/testing/src/` (chaos helpers, deterministic failure injection for LLM/pool/provider)
- `apps/local-agent/test/e2e-local/` (integration harness with fake `wsl.exe`/container runtime shim and real git bare repo)
- `docs/testing/load-results.md`, `docs/testing/chaos-results.md`
- `.github/workflows/load-nightly.yml` (scheduled load smoke; artifacts for reports)

**Interfaces to create**

- Unified end-to-end journey (runs against Node API + Postgres built in CI smoke, with FakeLlm provider adapter and fake GitHub API/`gh` shim, and a simulated Local daemon or real daemon process in sandbox shim mode):
  1. Manager registers/logs in, onboards as manager, creates project with brief and Spark budget.
  2. AI phase generation (FakeLlm deterministic phases with dependencies, acceptance criteria) → manager edits/reviews → publish.
  3. Developer registers/logs in, onboards as developer, pairs Local (device flow), opens Mission Control.
  4. Local puller sees ready phases only; claims first ready phase; lease/heartbeat recorded; audit entries exist.
  5. Agent run starts in sandbox shim (fake sandbox executes real commands in a temp workspace or truly isolated temp container if available; for CI use an isolated temp directory shim clearly named `fake-sandbox` that still runs real test/git commands on fixture repo), edits phase doc/tests, runs gates, commits with model identity, pushes branch to bare remote, opens PR (fake GitHub).
  6. Local submits for review; manager sees evidence, approves; XP ledger entry + SSE `xp.awarded` + level progression update; phase done; lock row updated via `lock.sh` (issue closed simulation).
  7. Manager sends gift within limits (or verifies collusion guard blocks self), developer opens gift, entitlement applied, ledger entries append-only.
  8. Second phase remains blocked until dependency done, then becomes claimable.
  - Assert audit log coverage for each mutation, SSE event ordering/replay, no secrets in logs, and accessible UI path for key screens (Playwright portion covers Cloud web + Local web against wired test servers).
- Separate Local packaging journey: launch built daemon (or dev entry) → token exchange → mission control loads → terminal echo → sandbox capability detection (shim) → clean shutdown.
- Load tests:
  - HTTP mix: auth/login, marketplace listing/pagination, phase detail, claim attempts, heartbeat, SSE connections; scenarios at target concurrency (e.g., 200 concurrent virtual users, 500 SSE subscribers) with documented thresholds: p95 latency < 300ms for reads, < 500ms for writes at target on reference hardware/CI runner (generous CI thresholds vs reference capture), zero 5xx, rate limit behavior correct.
  - Claim storm: N concurrent claims on one phase → exactly one 201 and N-1 409, lease consistent, no deadlocks; sweep job handles expired leases.
  - SSE load: connect many listeners, broadcast bursts, measure delivery latency/memory, ensure disconnect cleanup.
  - Report results in `docs/testing/load-results.md` with environment, commands, metrics and known limits; nightly/manual workflow runs a smaller smoke.
- Key-pool chaos (`packages/testing` + `ai-engine` tests + integration):
  - Inject provider faults: 429 with/without Retry-After, 500 bursts, timeouts, hangs, invalid key 401/403, malformed JSON structured output, partial stream aborts.
  - Assert: cooldown windows per key/project honored (no early reuse before Retry-After), exponential backoff with jitter bounds, circuit breaker opens/half-open/closes correctly, invalid keys quarantined + owner notified, routing falls back to next logical model/task candidate, ResilientLlmClient repair-retries invalid structured output exactly once, usage logging records every attempt with no secrets, quota health reflects state, all-exhausted returns typed error and API maps to 429/503 with Retry-After, no unhandled rejections/timer leaks.
  - Project-group fairness: keys sharing `projectLabel` don't exceed group cooldown; health UI warning accurate.
  - Deterministic seeded chaos test (property-based sequence of faults) plus documented chaos scenarios in `docs/testing/chaos-results.md`.

**Tasks**

1. Build test fixtures/seed data and fake AI/GitHub providers; wire Playwright journey specs covering Cloud web + Local web with API/daemon test servers.
2. Implement the full journey automation (API-level orchestration + browser steps for critical UI) and ensure it runs in CI (or clearly gated job) with artifacts (traces/screenshots/logs).
3. Implement load scripts (k6/autocannon or Node tooling chosen and documented), claim-storm concurrency test and SSE load test; capture reference results and encode thresholds in CI smoke/nightly workflow.
4. Implement chaos fault-injection provider for LlmPort/key pool and comprehensive tests for the failure matrix; add property/seeded-sequence tests asserting invariants.
5. Fix any bugs/perf bottlenecks discovered (with regression tests) and update docs with results, known limits and tuning knobs.
6. Ensure `lock.txt`/issue flow semantics are exercised in the journey via scripted local clone or fake GitHub (no writes to real repo during tests).

**Tests required**

- E2E journey spec passes end-to-end (deterministic, seeded, no live network/AI/GitHub secrets) with audit/SSE assertions and Playwright trace artifacts on failure.
- Local daemon journey: packaged/dev binary boots, auth exchange, terminal round-trip, graceful shutdown.
- Load: claim storm exactly-one-winner, zero 5xx, latency thresholds on CI smoke; nightly/full report committed for reference hardware.
- Chaos: full provider-fault matrix assertions on cooldown/breaker/quarantine/fallback/repair/usage/health/typed errors; seeded property test across random fault sequences.
- Regression: no leaked timers/handles in chaos and SSE tests; memory bounded in SSE load smoke.

**Definition of done**

- [ ] Full manager→developer→local agent→approval→XP→gift journey is automated and green in CI (with fakes for external services).
- [ ] Load tests cover claim storms, API reads/writes and SSE with documented results and thresholds; nights/weekly smoke workflow exists.
- [ ] Key-pool chaos matrix passes and documents honest degradation under provider failures.
- [ ] Bugs/perf findings fixed with regression tests and recorded results.

### P9.3 Observability, documentation site, demo data, onboarding and launch polish

**Goal.** Make Conductor operable and presentable: structured logs/metrics/error tracking behind ports with adapters for both runtimes, a real documentation site, seeded demo data, guided onboarding, final UX/accessibility polish and a launch checklist sign-off.

**Files/packages touched**

- `packages/application/src/ports/observability.ts` (`LoggerPort` final, `MetricsPort`, `ErrorTrackerPort`, `HealthCheckPort`)
- `apps/cloud-api/src/adapters/observability/` (`json-logger.ts`, `prometheus-metrics.ts` or Cloudflare Analytics Engine/Logpush adapter, `sentry-error-tracker.ts` optional HTTP adapter without hard dependency, `health-checks.ts`)
- `apps/local-agent/src/adapters/observability/` (`local-logger.ts`, `local-metrics.ts`, `diagnostics-bundle.ts`)
- `apps/cloud-api/src/http/routes/health.ts` (extend `/readyz` with dependency checks: DB, migrations, DO binding, queue; `/metrics` protected or token-gated when enabled)
- `apps/cloud-api/src/http/routes/ops.ts` (optional admin diagnostics summary: queue lag, lease sweep stats, key-pool health aggregate without secrets)
- `apps/cloud-api/scripts/seed-demo.ts` (idempotent demo manager/developer/project/phases/claims/gifts for self-hosting/demo)
- `apps/cloud-web/src/features/onboarding/` (`tour.tsx`, `checklist.tsx`, `help-hints.tsx`)
- `apps/local-web/src/features/onboarding/` (`first-run-guide.tsx`, `sandbox-setup-wizard.tsx`)
- `docs-site/` (VitePress or Docusaurus/Astro Starlight — choose lightweight, deployable to GitHub Pages/Cloudflare Pages) with content from `docs/` + API reference (OpenAPI viewer), quickstarts, self-hosting guides, skill/agent docs
- `.github/workflows/docs.yml` (build + deploy docs site to GitHub Pages on main)
- `docs/launch-checklist.md`, `docs/operations.md` (runbooks)

**Interfaces to create**

- Observability ports in application (domain never logs/imports): `LoggerPort` (structured fields, child context, redaction), `MetricsPort` (counter/gauge/histogram with low-cardinality labels), `ErrorTrackerPort` (captureException with redacted context, no PII/secrets), `HealthCheckPort` (composite readiness checks with per-check status/latency).
- Cloud API adapters: JSON logger with requestId/userId pseudonymization/redaction; metrics adapter (`/metrics` Prometheus text format when `METRICS_TOKEN`/config enabled, counters: http_requests_total by route/status, latency histogram, sse_connections, claim_attempts/outcomes, lease_sweeps, ai_calls by logical model/outcome, key_cooldowns/quarantines, queue lag if observable; Workers can emit via Logpush/Analytics Engine adapter documented); error tracker adapter posting to configurable Sentry-compatible DSN endpoint or no-op when unset (never blocks requests, failure-safe); readiness checks for DB connectivity, migration version, DO/queue bindings; request logging excludes secrets/prompts/keys (regression tests).
- Local agent observability: rotating file logs with redaction, local diagnostics endpoint/bundle (zip of redacted logs + config summary + versions + sandbox capabilities, never tokens/keys/prompts), metrics for agent runs/leases/sandbox health; UI "Copy diagnostics" button.
- Ops runbooks/operations doc: log fields, metrics list, alert suggestions (5xx rate, p95 latency, readyz failing, SSE drops, claim conflict anomalies, key quarantine spikes, lease sweep backlog), incident triage, backup/restore reminder (from P8), secret rotation.
- Seed/demo: `seed-demo.ts` creates deterministic demo accounts (documented credentials for local dev only, refuses to run in production env unless explicit flag), projects with phases, sample claims/progress and some ledger/gift data; idempotent and safe; README/quickstart references it.
- Onboarding: Cloud first-run checklist per role (manager: create project/generate/publish/approve/gift; developer: browse/claim/pair local/open terminal) with dismissible progress stored per user/preference; Local first-run guide: pair device, detect sandbox runtime, choose image, open terminal, pick phase; contextual help links; all keyboard accessible and dismissible. Tours never block core UI.
- Docs site: landing with quickstarts (Manager, Developer + Local install, Self-host Cloudflare, Self-host Docker), concepts (phases/lock protocol/skill/key pool/gamification/serious mode), API reference from OpenAPI artifact, architecture/ADRs/design system links, search (built-in local search), versioned link to releases; deployed via GitHub Actions Pages workflow; docs build tested in CI (links check).
- Final polish pass: copy review, empty/error/loading states audit across Cloud web/Local web, mobile/responsive spot checks (Cloud web), consistent terminology ("Sparks", "XP", "Conductor Local", ranks), favicon/metadata, README updated with badges/quickstart/screenshots (placeholders allowed if captured), package versions, CHANGELOG.
- Launch checklist (`docs/launch-checklist.md`): all quality gates green on main, CI/nightly green, security findings resolved/accepted, release artifacts verified (P8), deployment smoke passed both runtimes, docs deployed, seed/demo verified, accessibility audit sign-off, backups/runbooks reviewed, support/disclosure channels listed, license/third-party notices, final tag/release created.

**Tasks**

1. Define observability ports and implement adapters for Cloud API (Workers/Node) and Local agent with redaction tests; wire request IDs across logs/errors/traces.
2. Add `/metrics` (guarded) and enhanced `/readyz`/diagnostics endpoints with tests; document metrics and sample alert rules.
3. Build deterministic demo seed script and test idempotency/production guard; add usage to README.
4. Implement Cloud and Local onboarding checklists/guides with persistence and accessibility tests.
5. Create the docs site with quickstarts, concepts, hosted OpenAPI reference, search and docs deploy workflow; validate links/build in CI.
6. Final polish pass across UI copy/states, responsive checks and accessibility re-run (axe + keyboard) for Cloud and Local; update README/CHANGELOG/screenshots.
7. Write `docs/operations.md` and `docs/launch-checklist.md`; execute checklist, fix remaining issues, tag final release (coordinating with P8 workflow) and record sign-off in the P9 issue.

**Tests required**

- Observability: logger redacts configured secret patterns/keys/cookies/prompts; metrics counters increment for request/claim/AI/key outcomes (unit/integration); `/readyz` reports failing checks with 503 and passes when healthy; error tracker failures never break requests; diagnostics bundle excludes tokens/keys/prompts (test with fixture secrets).
- Seed/demo: idempotent second run no duplicates; refuses production flag without override; password meets policy and is clearly dev-only.
- Onboarding: component tests for step completion/dismissal persistence; keyboard/focus and axe.
- Docs: build succeeds, internal links resolve (link checker), OpenAPI page renders current artifact; docs workflow dry-run passes.
- Final e2e/accessibility: run Playwright suite + axe across Cloud and Local critical pages one last time; verify README links/quickstart commands.

**Definition of done**

- [ ] Structured logs, metrics, error tracking ports/adapters and health/readiness checks are implemented and documented for both runtimes.
- [ ] Demo seed data, onboarding guides/checklists and diagnostics bundle work and are tested.
- [ ] Documentation site is live-deployable via CI with quickstarts, concepts, API reference and search.
- [ ] Final polish pass complete; launch checklist signed off; release tagged with green CI and all artifacts verified.

## Phase definition of done

- [ ] P9.1–P9.3 complete and ticked on the P9 issue.
- [ ] Security reviews and audits documented; no unresolved high/critical findings; secrets absent from repo/history/artifacts.
- [ ] Full journey e2e, load results and key-pool chaos results are documented and green in CI.
- [ ] Observability, docs site, demo seed, onboarding and launch checklist are complete.
- [ ] Final release published via the P8 workflow; `pnpm verify` and CI green on `main`; PR merged, `lock.txt` DONE and issue closed.
