---
id: P6
title: Local agent runtime
slug: local-agent
depends_on: [P2, P3]
---

# P6 — Local agent runtime

## Goal

Build **Conductor Local**, the single Node.js runtime that turns a developer's machine into a sandboxed agent workstation: a launcher and Hono daemon bound strictly to `127.0.0.1` with a random per-run token, terminal session via `node-pty`, cloud pairing and offline-capable sync, an isolated sandbox layer (WSL2 Ubuntu/Arch VMs on Windows, container fallback via Podman/Docker elsewhere) behind `SandboxPort`, an `AgentAdapterPort` that runs opencode first (plus a generic CLI adapter) inside the sandbox with the phase-worker skill injected, and a git worker that enforces branch/commit/push cadence and opens pull requests. All agent work (clone, install, run, tests, push) happens inside the sandbox, never on the host.

## Dependencies

- Blocked by P2 (auth device pairing, claims/leases/heartbeats, SSE) and P3 (AI endpoints wiring for conflict explanation). Uses P1 ports (`SandboxPort`, `AgentAdapterPort`, `ClockPort`, `IdPort`, etc.).

## Subphases

### P6.1 Launcher and daemon

**Goal.** One entrypoint starts the local daemon, secures it with a random per-run token on loopback, opens the default browser authenticated, attaches a terminal window, and shuts down cleanly.

**Files/packages touched**

- `apps/local-agent/src/launcher/` (`main.ts`, `daemon-process.ts`, `open-browser.ts`, `open-terminal.ts`, `single-instance.ts`)
- `apps/local-agent/src/daemon/` (`server.ts`, `config.ts`, `auth-token.ts`, `shutdown.ts`, `static-assets.ts`)
- `apps/local-agent/src/adapters/` (`clock.ts`, `id.ts`, `logger.ts`, `local-store.ts`)
- `apps/local-agent/src/storage/` (`sqlite.ts`, schema/migrations for local state, offline queue)
- `apps/local-agent/test/launcher/`, `apps/local-agent/test/daemon/`
- `apps/local-agent/package.json` (bin entry `conductor`, deps: `hono`, `@hono/node-server`, `node-pty`, `better-sqlite3` or built-in `node:sqlite`, `zod`)

**Interfaces to create**

- `LocalConfig` parsed with Zod at the single composition root: port policy (preferred fixed port with fallback to ephemeral), data directory (`~/.conductor` or `CONDUCTOR_HOME`), log level, browser autostart flag, terminal preference, cloud API URL, sandbox preference, feature flags. No `process.env` reads outside config parsing.
- `DaemonAuth`: 256-bit random per-run token (crypto.randomBytes) never printed in logs; browser launch opens `http://127.0.0.1:<port>/?token=<one-time>` which the web app exchanges via `POST /api/v1/local/auth/exchange` for an httpOnly SameSite=Strict session cookie bound to daemon lifetime; terminal client/CLI reads token from a restricted file (`0600`/user ACL) or stdin; requests without valid token/session get 401.
- Local server binds `127.0.0.1` only; rejects `Host` headers other than loopback; sets strict CORS (only its own origin), security headers and CSP; no remote access.
- Endpoints: `GET /api/v1/local/health` (authenticated), `POST /api/v1/local/auth/exchange`, static file serving for built `local-web`, WebSocket/SSE realtime channel, terminal endpoints (P6.3/P7.3), shutdown endpoint requiring confirmation token.
- Launcher flow: single-instance lock (if already running, open browser to existing port), start daemon (in-process or child process), wait for health, open browser, open terminal window attached to the local session (Windows Terminal/cmd/conhost with `conductor attach` TUI or plain log+prompt; Linux/macOS terminal emulator fallback to printing the attach URL), handle SIGINT/SIGTERM gracefully: stop agents, notify cloud of pending heartbeat state, flush offline queue, close PTYs, exit.
- Local state persistence: SQLite database in data directory with versioned migrations: `settings`, `pairing_credentials` (tokens), `offline_queue`, `workspaces`, `sandbox_instances`, `agent_runs`, `terminal_sessions`, `event_cursor`. Sensitive tokens stored via OS credential store when available (Windows Credential Manager / macOS Keychain / libsecret) with restricted-permission encrypted-file fallback.

**Tasks**

1. Implement config parsing, data directory setup with restrictive permissions, structured file logger with rotation and redaction.
2. Implement the launcher, single-instance lock, health wait and graceful shutdown; make port selection robust if preferred port is taken.
3. Implement daemon auth: one-time token exchange → session cookie; token file permissions; CSRF protection for local mutations (SameSite + custom header token).
4. Serve built local-web assets from `apps/local-web/dist` (fallback message when not built) and add an `/api/v1/local/health` endpoint with version/sandbox capability summary.
5. Add terminal attach command (`conductor attach`) that connects via local IPC/WebSocket to the PTY session.
6. Add tests for config, token auth, loopback enforcement, shutdown and launcher flow using fakes for browser/terminal spawn.

**Tests required**

- Unit: config validation/unknown keys; token generation/exchange/expiry; host-header rejection; static path traversal rejection; clean shutdown ordering.
- Integration: boot daemon on ephemeral port, exchange token, call health, assert cookie flags (`httpOnly`, `SameSite=Strict`, loopback), shutdown; second launch detects existing instance.
- Security: token never logged; non-loopback interface refused; cross-origin requests rejected.

**Definition of done**

- [ ] `conductor` launcher starts the daemon on 127.0.0.1 with a random per-run token, opens browser and terminal, and shuts down cleanly.
- [ ] Local auth exchange and restricted token storage work and are tested.
- [ ] Local SQLite state and migrations exist; no secrets are logged.

### P6.2 Cloud pairing, phase sync, claim/heartbeat and offline queue

**Goal.** Connect Conductor Local to Conductor Cloud securely (device pairing), pull only claimable work, claim/heartbeat through the authoritative cloud API, push progress, and survive offline periods with an idempotent replay queue.

**Files/packages touched**

- `apps/local-agent/src/cloud/` (`pairing.ts`, `cloud-client.ts`, `sse-client.ts`, `sync-service.ts`, `claim-coordinator.ts`, `heartbeat-scheduler.ts`)
- `apps/local-agent/src/offline/` (`offline-queue.ts`, `replay-worker.ts`, `idempotency.ts`)
- `apps/local-agent/src/adapters/credentials/` (`credential-store.ts`, OS keychain + file fallback)
- `apps/local-agent/src/domain/` (local sync state machines as pure functions where not already in domain)
- `apps/local-agent/test/cloud/`, `apps/local-agent/test/offline/`

**Interfaces to create**

- Device pairing flow: `startPairing()` calls `POST /api/v1/auth/device/start`, displays user code and verification URL, polls `POST /api/v1/auth/device/token` at server interval until approved/expired, stores access/refresh token in credential store, never displays tokens in UI/logs; pairing can be revoked from Cloud web.
- `CloudClient` (typed fetch wrapper): injects bearer token, handles 401 with single refresh-token rotation, maps error envelope, supports `If-None-Match`/ETags or `since` cursors for phase pull; request timeouts and cancellation.
- Phase puller: fetches claimable marketplace phases (`published`, dependency-ready, unclaimed) plus the developer's active claims; never claims locally without cloud success; filters by user selection/preferences (project, tags, max concurrent phases configurable).
- `ClaimCoordinator`: `claim(phaseId)` → `POST /api/v1/phases/:id/claim` with idempotency key; on success writes lock-equivalent state (`lock.txt` row updated via `scripts/lock.sh claim` inside sandbox clone with the same branch name), emits local event; on conflict refreshes list; release calls cloud release then updates lock row; submit sends evidence/PR link and transitions lock row via `lock.sh` (local agent path — cloud claim remains authoritative).
- `HeartbeatScheduler`: renews active claim lease at one-third of TTL with jitter, pauses when offline and queues nothing for heartbeats (missed heartbeats can expire; on reconnect checks claim status before continuing work), exponential backoff on transient failures, stops on 4xx lease loss and surfaces UI alert.
- `SyncService`: SSE subscription to cloud `/api/v1/events` for project/claim changes; resync full snapshot on reconnect using `Last-Event-ID`; local state projection includes phases, claims, progress, gamification events.
- `OfflineQueue`: append-only SQLite table with `(id, kind, payload_json, idempotency_key, created_at, attempts, next_attempt_at, status)`; kinds: claim, release, submit, progress event, conflict request; FIFO per phase with ordering constraints; `ReplayWorker` drains when online with exponential backoff and honors `Retry-After`; server idempotency keys prevent duplicate claims/submissions; permanent 4xx errors move to dead-letter with UI surfacing.
- Progress sync: batches agent/terminal progress events (throttled) with monotonic sequence numbers; cloud stores latest and fans out via SSE; drops/coalesces safe-to-lose progress when offline but must deliver state transitions (submit/release/claim).

**Tasks**

1. Implement pairing flow UI/CLI states and credential storage; add disconnect/revoke handling.
2. Implement `CloudClient` with token refresh/rotation, error mapping and cancellation.
3. Implement claim/release/submit coordination with optimistic local state reconciled from server responses; integrate `lock.sh` updates in the working clone (never hand-edit `lock.txt`).
4. Implement heartbeat scheduler with lease TTL awareness and backoff; cancel on release/submit/lease loss.
5. Implement the offline queue and replay worker with idempotency; add schema migration and crash-safety tests (simulate process restart mid-queue).
6. Implement SSE client and reconnect/resync; expose sync status to local UI (online/offline/behind/dead-letter).
7. Add integration tests against a fake cloud server (or MSW-style Hono mock) covering pairing, claim conflict, lease expiry, offline replay and duplicate suppression.

**Tests required**

- Unit: token refresh single-flight; error mapping; heartbeat timing (FakeClock) and jitter bounds; offline queue ordering/idempotency/dead-letter transitions; backoff with `Retry-After`.
- Integration: pair device → pull ready phases only → claim one (conflict path returns 409 and refreshes) → heartbeat renews → go offline, queue submit → go online, replay delivers exactly once → submit success; process restart preserves queue.
- Security: tokens never logged or shown in UI; credential file permissions restricted; revoked pairing forces re-pair.

**Definition of done**

- [ ] Device pairing works end-to-end with secure credential storage and revocation handling.
- [ ] Local pulls only dependency-ready unclaimed phases; claims/heartbeats/submissions go through the cloud API and keep `lock.txt` in sync through `lock.sh`.
- [ ] Offline queue replays idempotently after reconnection/restart; dead letters surface in UI.
- [ ] SSE sync and reconnect/resync are tested against a fake cloud.

### P6.3 Sandbox manager: WSL2 and container adapters behind `SandboxPort`

**Goal.** Isolate all agent execution inside dedicated sandboxes: WSL2 guest distributions (Ubuntu LTS or Arch images) on Windows, and a Podman/Docker container runtime fallback on Linux/macOS or when WSL is unavailable, with resource limits, health checks, snapshots and destruction.

**Files/packages touched**

- `packages/application/src/ports/sandbox.ts` (finalize contract from P1)
- `apps/local-agent/src/adapters/sandbox/` (`wsl-sandbox.ts`, `container-sandbox.ts`, `sandbox-manager.ts`, `sandbox-capabilities.ts`, `command-runner.ts`, `image-catalog.ts`)
- `apps/local-agent/src/adapters/sandbox/provisioning/` (`ubuntu-cloud-init.yaml`, `arch-bootstrap.sh`, `container-base.Dockerfile`, `provision-script.sh`)
- `apps/local-agent/test/sandbox/` (unit + contract suite runs, real WSL/container tests gated/skippable in CI where unavailable with fake adapter coverage)
- `packages/testing/src/contracts/sandbox-contract.ts` (reuse from P1.4)

**Interfaces to create**

- `SandboxPort` methods: `capabilities()`, `prepare(spec)`, `start(id)`, `exec(id, command, options): AsyncIterable<ExecChunk>` + exit status, `health(id)`, `snapshot(id)`, `restore(snapshotId)`, `destroy(id)`, `list()`. Spec includes distro/image (`ubuntu-24.04 | ubuntu-22.04 | arch | container`), CPU/memory/disk limits, workspace mount path, labels (phaseId/userId), network policy (egress allowed for package install/git; no inbound).
- `WslSandboxAdapter`: talks to `wsl.exe` with argument arrays (no shell injection): lists distros, imports provisioned rootfs images (user-downloaded or built tarballs; checksum verified, no silent download without consent), `--install` guidance flow, launch with `-d <distro> --cd <path> -u <user> -- <command>`, `--terminate` for stop, `--unregister` for destroy; each workspace uses an isolated distro or shared distro with isolated Linux user + directory (documented tradeoff, default isolated user/workspace). Snapshots via `wsl --export` tar. Health check runs a probe command inside distro.
- `ContainerSandboxAdapter`: Podman preferred, Docker fallback; detects runtime via `--version`; builds/pulls base image only with explicit consent; creates containers with `--cpus`, `--memory`, `--pids-limit`, read-only root where possible + mounted workspace volume, no host Docker socket, non-root user inside, dropped capabilities, `--network` default bridge with egress; `exec`, `commit`/snapshot, `rm -f`.
- `SandboxManager`: chooses adapter by host platform + user preference + capability probe (Windows → WSL2 default, container fallback; Linux/macOS → container); maps typed errors (`SandboxUnavailable`, `SandboxNotFound`, `ProvisionFailed`, `ExecFailed`, `Timeout`, `ResourceLimit`); serializes lifecycle per sandbox; cleans up stale sandboxes on startup (with age threshold); never runs commands on host shell.
- Provision scripts install Node 22 LTS, git, pnpm, build essentials and agent CLIs inside the sandbox only; are idempotent and versioned; verify checksums/signatures where available.
- Security: all exec commands go through argument-vector runners inside sandbox; workspace path validation prevents traversal; no host credential mounts except the paired cloud workspace clone and git credentials scoped to the sandbox clone; document residual risks (kernel isolation shared by containers, WSL2 VM boundary).

**Tasks**

1. Finalize the `SandboxPort` contract and error taxonomy; run the shared contract suite against both adapters using command-runner fakes for unit tests and real runtime smoke tests where available.
2. Implement `WslSandboxAdapter` lifecycle via `wsl.exe` with argument arrays, provision/snapshot/terminate/unregister and probe health.
3. Implement `ContainerSandboxAdapter` (Podman/Docker detection) with resource limits, mount validation and cleanup.
4. Implement `SandboxManager` capability detection, preference handling and stale cleanup; expose capabilities/status to the local UI.
5. Write provisioning artifacts (Ubuntu cloud image/rootfs instructions, Arch bootstrap, base Dockerfile) and idempotent provisioning scripts; include checksum pinning and consent flow for image downloads/pulls.
6. Add tests: fake `wsl.exe`/`podman` command runners asserting exact argv and error mapping; contract suite runs; parsing of `wsl -l` (UTF-16 output on Windows) and runtime version probes; path traversal and injection rejection.
7. Document host requirements and setup in `apps/local-agent/README.md` (WSL2 install/enable virtualization, Ubuntu/Arch image choice, Podman/Docker alternatives, resource expectations).

**Tests required**

- Contract: `SandboxContract` suite (idempotent prepare, exec streaming/exit codes, health, snapshot/destroy, typed errors) for both adapters using injected fake command runners.
- Unit: adapter selection matrix (Windows/Linux/macOS × capabilities); argv construction for `wsl.exe`/`podman`; UTF-16 distro list parsing; resource limit flag mapping; stale sandbox cleanup; injection/path traversal rejection.
- Opt-in integration (local/dev, skipped in generic CI when runtime absent): import/provision a tiny test distro or container image, exec `uname -a`/node version, snapshot, destroy; verify host-isolation assumptions (no host files created outside workspace).
- Security: no shell string interpolation for commands; workspace mounts restricted; host Docker socket never mounted into containers.

**Definition of done**

- [ ] `WslSandboxAdapter` and `ContainerSandboxAdapter` both satisfy `SandboxPort` and pass the contract suite.
- [ ] SandboxManager picks WSL2 on Windows (Ubuntu LTS or Arch selectable) with container fallback, and container on Linux/macOS.
- [ ] Resource limits, health checks, snapshots, stale cleanup and typed errors are implemented.
- [ ] Provisioning is idempotent, versioned and documented; no agent work runs on the host.

### P6.4 Agent runner: `AgentAdapterPort`, opencode adapter and generic CLI adapter

**Goal.** Run coding agents inside the sandbox with the phase context and `phase-worker` skill injected, set git identity to the model name, stream output to the local terminal and cloud progress, and enforce cancellation/timeouts.

**Files/packages touched**

- `packages/application/src/ports/agent-adapter.ts` (finalize from P1)
- `apps/local-agent/src/adapters/agent/` (`opencode-agent-adapter.ts`, `generic-cli-agent-adapter.ts`, `agent-runner.ts`, `prompt-builder.ts`, `agent-registry.ts`, `stream-multiplexer.ts`)
- `apps/local-agent/src/adapters/agent/templates/` (AGENTS.md + phase-worker skill injection assets, copied or packaged at build)
- `apps/local-agent/test/agent/`
- `apps/local-agent/src/workspace/` (`workspace-manager.ts`, `phase-clone.ts`)

**Interfaces to create**

- `AgentAdapterPort`: `detect(sandboxId)`, `prepare(sandboxId, runSpec)`, `run(sandboxId, runSpec, callbacks): Promise<Result<AgentRunResult, AgentError>>`, `cancel(runId)`; `RunSpec` includes phase id/title/doc path, project brief excerpt, skill path, model name/identity string, workspace path, timeout, env allowlist (no cloud/host secrets), max turns/budget hints; callbacks receive ordered stdout/stderr chunks, status transitions (`queued → preparing → running → testing → pushing → completed|failed|cancelled`), usage/agent-minutes evidence.
- `OpencodeAgentAdapter` (first-class): installs/detects opencode inside the sandbox, writes config (`opencode.json`/agents config) and injects the repository `AGENTS.md` and `.opencode/skills/phase-worker/SKILL.md` (plus `.claude/skills` mirror) into the workspace clone, sets repo-local git identity to the chosen model name and `user.name`/`user.email` (`<model-slug>@agents.conductor.local`), launches opencode non-interactively with the phase prompt and chosen model/provider config; parses structured/streamed output when available; ensures the agent does not claim/edit `lock.txt` inconsistently (the runner owns lifecycle calls).
- `GenericCliAgentAdapter`: runs any configured CLI agent command with a generated prompt file (`.conductor/prompt.md`) and environment; supports `{promptFile}`, `{workspace}` placeholders in configured argv (no shell), captures streamed stdout/stderr, detects exit codes; documented examples (Claude Code CLI, other CLIs) without embedding secrets.
- `PromptBuilder`: assembles the run prompt from phase doc, acceptance criteria, completion protocol (tests first, gates, commit/push cadence, phase-worker skill), model identity and stop conditions; redacts known secret patterns; bounded size.
- `StreamMultiplexer`: fans out chunk streams to (a) local terminal/PTY viewers, (b) cloud progress push (throttled/coalesced with sequence numbers), (c) local log file; never includes secret env values; handles slow consumers with bounded buffers.
- `AgentRunner`: orchestrates prepare workspace → run adapter → parse results/test evidence → notify git worker; records `agent_runs` locally and active agent-minutes with start/stop heartbeats (for XP evidence); enforces wall-clock timeout, cancellation, and sandbox teardown policy.
- `WorkspaceManager`: creates per-phase workspace inside sandbox from project repo URL, validates repo URL allowlist/format (https/ssh), injects skill/AGENTS assets, manages disk usage; no host checkout.

**Tasks**

1. Finalize `AgentAdapterPort` and error taxonomy; implement the contract suite in `packages/testing`.
2. Implement `OpencodeAgentAdapter` detection/config/prompt execution inside sandbox; include a deterministic fake "opencode" script for tests that exercises streaming, file edits, commits and failure modes.
3. Implement `GenericCliAgentAdapter` with argv-template placeholders and prompt file injection; validate configuration with Zod.
4. Implement `PromptBuilder` and skill asset injection (read from repo files or bundled copies verified against the repo skill at build/test time so they never drift).
5. Implement `StreamMultiplexer` and `AgentRunner` with status transitions, timeouts, cancellation, agent-minutes accounting and evidence capture (test results, exit status).
6. Wire `WorkspaceManager` to clone the project repository inside the sandbox and verify the phase docs/skill assets are present before running.
7. Add tests using fake CLI binaries inside a fake sandbox runner; verify git identity and provider config are set inside the sandbox clone, and that no host environment secrets leak into the run spec.

**Tests required**

- Contract: `AgentAdapterContract` suite for both adapters (prompt file injection, ordered stdout/stderr streaming, abort/cancel, non-zero exit mapping, timeout).
- Unit: prompt builder includes skill reference + acceptance criteria and excludes secrets; stream multiplexer ordering/backpressure; status state machine; agent-minutes computed with FakeClock; git identity strings match convention.
- Integration (fake sandbox command runner): run fake opencode script that edits a file, runs tests, commits with model identity and pushes; assert callback sequence and evidence. Cancel mid-run terminates process tree inside sandbox.
- Security: env allowlist excludes host secrets; repo URL validation blocks file:// and shell metacharacters; prompt/stream logs redact configured secret patterns.

**Definition of done**

- [ ] `AgentAdapterPort` has opencode (first) and generic CLI adapters passing the contract suite.
- [ ] The runner injects the phase context and skill, sets git identity to the model name and streams to terminal + cloud.
- [ ] Timeouts, cancellation, status transitions and agent-minutes evidence are implemented and tested.
- [ ] All execution happens inside the sandbox workspace clone.

### P6.5 Git worker: branch, commit/push cadence, PR creation and conflict explanation

**Goal.** Enforce clean git hygiene automatically inside the sandbox: clone, create the phase branch, commit/push with the model identity, open a pull request to `main`, update the cloud with links, and surface merge-conflict explanations from Gemini as suggestions with a diff.

**Files/packages touched**

- `apps/local-agent/src/git/` (`git-worker.ts`, `git-commands.ts`, `branch-naming.ts`, `commit-cadence.ts`, `pr-creator.ts`, `conflict-detector.ts`, `conflict-explainer.ts`)
- `apps/local-agent/src/adapters/git/` (`github-cli-provider.ts`, `git-provider-port.ts`)
- `apps/local-agent/test/git/`
- `packages/application/src/ports/` (finalize `GitProviderPort` if needed)

**Interfaces to create**

- `GitWorker`: executes git commands inside the sandbox via `SandboxPort.exec` (never host git): clone repo, configure repo-local identity (model name + agent email), create branch `phase/<PHASE>-<slug>` if absent, verify/update lock row through `scripts/lock.sh` (executed inside clone), stage and commit with Conventional Commit messages referencing the issue (`Refs #<N>`), enforce push cadence after every subphase/heartbeat and before session end, rebase on `origin/main` regularly and before PR, push branch to origin, open PR (title `[Pn] <title>` or conventional equivalent, body including `Refs #<issue>` + summary + gate checklist).
- `BranchNaming`: validate/normalize `phase/<PHASE>-<slug>`; reject direct commits to `main` from Local; detect branch already checked out/conflicts.
- `CommitCadence`: policy engine tracking last commit/push timestamps and dirty state; warns/flags violations to runner/UI; creates checkpoint commits only when working tree has meaningful changes (no empty commits); validates commit messages start with allowed Conventional Commit types and reference the issue via commitlint config if available.
- `PrCreator` behind `GitProviderPort`: GitHub implementation using `gh` CLI inside sandbox (preferred, authenticated via scoped device token or `GH_TOKEN` injected only into sandbox env for the git step) or REST API with PAT; returns PR URL/number; handles "PR already exists" by updating/reusing; records PR link on cloud issue and submit-for-review payload.
- `ConflictDetector`: detects rebase/merge conflicts from git output, captures base/ours/theirs snippets and file paths (bounded size), and never resolves automatically.
- `ConflictExplainer`: calls cloud AI endpoint (`POST /api/v1/phases/:id/conflict-explain`) with the conflict context; receives explanation + proposed resolution diff (suggestion only). Local UI displays diff in the conflict panel; applying is always an explicit human action that then runs tests and commits.
- Cloud submission: on success, `ClaimCoordinator` submits phase for review with evidence (branch, PR link, test summary, coverage delta) and updates `lock.txt` row state consistently (DONE local lock semantics happen after merge per protocol; local runner marks heartbeat/submitted metadata and leaves final DONE to completion flow).
- Completion flow when PR merged/approved: detect via provider polling or cloud event; tick every checkbox on the phase issue and close it with a summary and merged PR/merge-commit link, then run final `scripts/lock.sh done <PHASE>` inside clone (validated closed/ticked issue, label synced to `status:done` before pushing DONE) and `scripts/lock.sh verify` (delegated to server-side automation where available; local fallback uses `gh` with minimum scopes).

**Tasks**

1. Implement sandbox-only git command runner with argument arrays and typed errors; never call host git for phase work.
2. Implement branch creation, identity config, commit message validation/reference, push helper with retry on non-fast-forward (rebase then retry once; otherwise stop and surface).
3. Implement PR creation/reuse through `GitProviderPort` and the GitHub adapter; map auth/scope errors clearly.
4. Implement conflict detection/explanation request via cloud AI endpoint and expose the result for the UI panel; ensure no auto-apply path exists in code.
5. Wire `GitWorker` into `AgentRunner` lifecycle (pre-run clone/branch, post-step commit/push, final PR submission).
6. Add tests with a real local bare git repo + fake `gh` binary (inside a fake sandbox command runner) for branch/commit/push/rebase/conflict scenarios; add provider contract tests.

**Tests required**

- Unit: branch name validation; commit message validation; cadence tracker (FakeClock); rebase/conflict parsing from git output; conflict explainer request/response schema (no auto-apply).
- Integration: bare remote + fake sandbox runner runs clone → branch → commit with model identity → push → PR (fake `gh`) → submit to fake cloud; "PR already exists" reuse; non-fast-forward rejection path; simulated conflict returns explanation payload and does not rewrite files.
- Security: git identity email conforms to `<slug>@agents.conductor.local`; no host git execution; tokens for `gh` injected only to that command and never logged; repo URL validation.

**Definition of done**

- [ ] Git worker clones, branches, commits with the model identity, pushes on cadence and opens PRs entirely inside the sandbox.
- [ ] `lock.txt` is updated through `lock.sh` inside the clone; cloud remains the source of truth for issue/PR state.
- [ ] Merge conflicts are detected and explained via Gemini as suggestions with a diff; nothing is auto-applied.
- [ ] Tests cover happy path, PR reuse, non-fast-forward, conflicts and secret redaction.

## Phase definition of done

- [ ] P6.1–P6.5 complete and ticked on the P6 issue.
- [ ] A developer can pair Conductor Local, pick a ready phase, run an agent (opencode or generic) inside a WSL2/container sandbox, and get a PR with tests and synced lock/issue state.
- [ ] All phase work happens inside the sandbox; loopback-only daemon security model is proven by tests.
- [ ] Sandbox and agent adapter contract suites pass; offline replay is idempotent.
- [ ] All quality gates pass; docs/ADRs updated; PR merged, `lock.txt` DONE and issue closed.
