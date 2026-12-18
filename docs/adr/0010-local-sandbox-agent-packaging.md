# ADR-0010: Local sandbox, agent adapters, git worker and packaging

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P6, P7, P8

## Context

Conductor Local runs coding agents on a developer's own machine. Agents edit files, install
dependencies and execute arbitrary commands; running them directly on the host risks the user's
files, credentials and system. Developers use Windows (where WSL2 is the practical Linux
environment), Linux and macOS. The product must support opencode first-class and other CLI agents
generically, enforce git hygiene (branch naming, model identity, commit/push cadence, PRs) and
ship as an installable, updatable executable that does not require a source checkout.

## Decision

**Loopback daemon and launcher:**

- Conductor Local is one Node 22 runtime started by a `conductor` launcher. The daemon serves the
  built Local Web UI and an authenticated API/WebSocket channel bound strictly to `127.0.0.1`
  with a per-run 256-bit token exchanged for an `HttpOnly`, `SameSite=Strict` session cookie
  (ADR-0007). Single-instance lock, preferred-port fallback, single typed config parsed with Zod,
  graceful shutdown, rotating redacted logs and SQLite state in the data directory.

**Plugin-based sandboxing (`SandboxPort`):**

- All agent and git execution happens inside a sandbox, never on the host.
- Windows default: `WslSandboxAdapter` drives WSL2 (Ubuntu LTS or Arch, selectable) with
  argument-array `wsl.exe` invocations, isolated workspace/user, health probes, snapshots via
  export/import, idempotent provisioning scripts (Node 22, git, pnpm, build tools, agent CLIs) and
  explicit consent for image downloads with checksum verification.
- Linux/macOS and fallback: `ContainerSandboxAdapter` uses Podman (preferred) or Docker with CPU,
  memory and PID limits, non-root user, dropped capabilities, read-only root where possible, a
  mounted workspace volume, egress networking and **no host Docker socket mounted**.
- `SandboxManager` chooses the adapter from platform, preference and capability probes, serializes
  lifecycle operations, cleans stale sandboxes and maps failures to typed errors. Provisioning
  scripts are versioned and idempotent. Host isolation tradeoffs (shared kernel for containers,
  VM boundary for WSL2) are documented honestly.
- The Local Web Mission Control manages VMs with live metrics and explicit confirmations for
  destructive actions; a docked xterm.js terminal talks to PTY sessions over the authenticated
  local channel.

**Agent execution (`AgentAdapterPort`):**

- `OpencodeAgentAdapter` is the first-class adapter: detects/installs opencode inside the
  sandbox, injects `AGENTS.md` and the `phase-worker` skill (`.opencode/skills/...` plus the
  `.claude/skills/...` mirror), sets repo-local git identity to the model name
  (`<model-slug>@agents.conductor.local`), runs non-interactively with the phase prompt and
  streams output/status to the local terminal, cloud progress and logs.
- `GenericCliAgentAdapter` runs any configured CLI using an argument template with
  `{promptFile}`/`{workspace}` placeholders (no shell interpolation), a generated
  `.conductor/prompt.md`, an environment allowlist that excludes host secrets, and exit-code
  mapping.
- `PromptBuilder` assembles phase context and completion protocol, bounded in size and redacted;
  `StreamMultiplexer` fans out chunks with sequence numbers and backpressure. `AgentRunner` owns
  status transitions (`queued → preparing → running → testing → pushing → completed | failed |
cancelled`), timeouts, cancellation, and agent-minutes evidence from sandbox heartbeats.

**Git worker (`GitWorker`, `GitProviderPort`):**

- Git commands execute inside the sandbox through argument arrays only. The worker clones the
  project repo, creates `phase/<PHASE>-<slug>`, configures the model identity, enforces
  Conventional Commits referencing `Refs #<issue>` and commit/push cadence after each meaningful
  step and subphase, rebases on `origin/main`, pushes, and opens or reuses a PR through
  `GitProviderPort` (`gh` inside the sandbox with a scoped token injected only into that command,
  or a REST adapter).
- Merge conflicts are detected, captured (bounded) and explained by Gemini through
  `POST /api/v1/phases/:id/conflict-explain`. The result is a suggestion diff only; the code has no
  auto-apply path. Applying a suggestion is always an explicit confirmed human action followed by
  tests and a commit.
- `lock.txt` is updated only through `scripts/lock.sh` executed inside the sandbox clone; Cloud
  remains authoritative for claim leases.

**Packaging and updates:**

- Windows, Linux and macOS single executables are built with Node 22 Single Executable Application
  tooling, bundling the daemon, built Local Web assets and prebuilt native modules per
  platform/arch. Each binary supports `--version` and `--self-check` (bundled assets, SQLite
  migrations, sandbox capability probe) without opening a browser.
- Native installers (Windows MSI/NSIS, Linux `.deb`/`.rpm`/tarball, macOS pkg/dmg) include hooks
  for code signing/notarization when credentials exist; unsigned dev builds are labeled honestly.
- Releases publish SHA-256 checksums and a `latest.json` manifest. The updater validates manifest
  schema, semantic version, checksum and optional signature (Ed25519/minisign), downloads to a
  restricted temp location with size limits, and applies atomically on restart with rollback
  safety. Updates are opt-out and never execute arbitrary remote code. No secrets are bundled or
  logged.

## Consequences

### Positive

- Host machines are protected from agent mistakes by a clear VM/container boundary.
- opencode works out of the box; other CLI agents remain first-class through a generic adapter.
- Every phase execution produces a reviewable branch/PR with model identity and tests evidence.
- Users get a single executable installer and a safe update path on all three OSes.

### Negative / costs

- WSL2 setup and image downloads are environment-dependent; provisioning and diagnostics must be
  robust and well documented.
- Container isolation shares the host kernel; this residual risk is documented and mitigated with
  non-root, capability drops and no socket mounts.
- Native modules (`node-pty`, SQLite) complicate SEA packaging and require per-OS CI build
  runners.
- Supporting multiple agent adapters and git providers adds contract-test surface.

## Alternatives considered

- **Running agents on the host** — simple, unacceptable security and reproducibility risk.
- **Docker only** — poor Windows experience without WSL2; container fallback is kept instead.
- **Electron desktop app** — heavy runtime and auto-update complexity; a loopback browser UI
  with a Node executable is lighter and testable with Playwright.
- **Cloud-only sandboxes** — conflicts with offline/local-first privacy and adds compute cost;
  Local exists specifically to run on the developer's machine.
- **Auto-downloading VM images without consent** — surprising network/disk use; downloads require
  explicit consent and checksums.
- **Auto-applying AI conflict resolutions** — unsafe; manual confirmation plus tests is required.

## Compliance and verification

- `SandboxContract` and `AgentAdapterContract` suites run against both adapters using injected
  fake command runners and deterministic fake agent binaries; opt-in real WSL2/container smoke
  tests run where available.
- `SandboxManager` tests cover adapter-selection matrix, argv construction, UTF-16 WSL output
  parsing, resource flags, stale cleanup, path traversal/injection rejection.
- Security tests assert no host environment secrets in run specs, tokens not logged, repo URL
  validation, loopback-only daemon, host-header/CORS rejection.
- Git integration tests use a bare remote + fake `gh` inside a fake sandbox runner for branch,
  identity, commit/push cadence, PR reuse, non-fast-forward and conflict paths.
- Update tests cover version comparison, manifest validation, hash/signature rejection, rollback;
  packaging matrix runs `--version` and `--self-check` on each OS artifact in CI.

## Links

- [`docs/phases/P6-local-agent.md`](../phases/P6-local-agent.md)
- [`docs/phases/P8-packaging.md`](../phases/P8-packaging.md)
- [`docs/lock-protocol.md`](../lock-protocol.md)
- [ADR-0005](0005-claim-leases-and-lock-file.md)
- [ADR-0007](0007-auth-sessions-pat-pairing.md)
