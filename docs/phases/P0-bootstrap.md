---
id: P0
title: Bootstrap and governance
slug: bootstrap
depends_on: []
---

# P0 — Bootstrap and governance

## Goal

Create the GitHub repository and a working, enforceable monorepo foundation: strict TypeScript workspaces, pnpm + Turborepo, lint/boundary rules, formatting, tests with a coverage gate, CI, templates, labels, phase plans, the optimistic lock protocol, scripts and the `phase-worker` skill that every future agent must load. No product feature code is written in P0.

## Dependencies

- None. P0 is the root phase and is executed by the bootstrap agent only.

## Subphases

### P0.1 Create the repository, license, README and AGENTS.md

**Goal.** Establish the public repository and the entrypoint instructions every agent reads first.

**Files/packages touched**

- `README.md`, `LICENSE` (MIT), `.gitignore`, `.gitattributes`
- `AGENTS.md`
- `.agent-model` (local, gitignored: the exact model name of the agent)

**Interfaces to create.** None at runtime. Repository conventions: ESM only, Node 22 LTS, pnpm, Conventional Commits, repo-local agent identity (`user.name` = exact model name, `user.email` = `<model-slug>@agents.conductor.local`).

**Tasks**

1. Create the GitHub repository `conductor` with `gh repo create`; default branch `main`.
2. Initialise git, set the repo-local identity from the agent model, create `.agent-model` and ignore it.
3. Add `.gitignore` for dependencies, build output, coverage, local state, secrets, `.agent-model`, `.phase-issues` and WSL/Playwright artifacts.
4. Write `README.md` covering the product vision (Conductor Cloud + Conductor Local), repository map, phase workflow and quality gates.
5. Write `AGENTS.md` so opencode and every other agent loads the `phase-worker` skill before doing any work. The documented root `AGENTS.md` location is used; the skill paths point to `.opencode/skills/phase-worker/SKILL.md` (official opencode docs use plural `skills`) and the Claude mirror.
6. Add `.gitattributes` to enforce LF for shell scripts and text on Windows hosts.

**Tests required.** Repository bootstrap test: `git remote -v` points at the GitHub repo; a clean clone contains `AGENTS.md`; `AGENTS.md` names the `phase-worker` skill and the non-negotiable rules.

**Definition of done**

- [ ] Repository exists on GitHub and `main` is pushed.
- [ ] `README.md`, `LICENSE`, `.gitignore`, `.gitattributes`, `AGENTS.md` exist and are committed.
- [ ] Local git identity uses the model name and `agents.conductor.local` email; `.agent-model` is gitignored.

### P0.2 Configure pnpm workspaces, Turborepo, TypeScript and quality tooling

**Goal.** Make the workspace layout real and make every quality gate runnable locally with one command.

**Files/packages touched**

- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.nvmrc`, `tsconfig.base.json`, `tsconfig.json`, `tsconfig.typecheck.json`
- Tooling: `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `vitest.config.ts`, `.dependency-cruiser.cjs`, `commitlint.config.cjs`, `.lintstagedrc.json`, `.husky/pre-commit`, `.husky/commit-msg`
- Skeleton packages/apps: `packages/{domain,application,contracts,ai-engine,gamification,ui-kit,testing}`, `apps/{cloud-api,cloud-web,local-agent,local-web}`

**Interfaces to create**

- Workspace package names `@conductor/*` with source-first exports (`src/index.ts`) for bundler/Vitest consumption and `tsc -b` project references for build.
- Root scripts: `build`, `lint`, `format:check`, `typecheck`, `test`, `test:coverage`, `deps:check`, `verify`, `lock:verify`.
- `eslint-plugin-boundaries` policies: `domain → domain`; `application → domain, application`; `contracts → domain, application, contracts`; `engine → domain, application, contracts, engine`; `ui-kit → contracts, ui-kit`; `testing → inner packages`; `ui → contracts, ui-kit, testing, ui`; `app → all non-app layers + same app group`.
- `boundaries/dependencies` + `no-restricted-imports` keep domain and application free of frameworks, Cloudflare, Node built-ins, React, databases and third-party npm packages.
- `dependency-cruiser` rules: `no-circular`, `domain-is-pure`, `application-depends-inward`, `packages-never-import-apps`, no Node built-ins or npm packages in inner layers.

**Tasks**

1. Add `pnpm-workspace.yaml` for `packages/*` and `apps/*`; pin `packageManager` to the pnpm version used in CI and Node engine `>=22`.
2. Add root TypeScript strict base (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noUnused*`, `verbatimModuleSyntax`, `isolatedModules`, ESM/Bundler resolution) and per-workspace composite configs wired into the root solution and `tsconfig.typecheck.json`.
3. Add ESLint flat config with `typescript-eslint` strict + stylistic type-checked presets, explicit `no-explicit-any`, architecture boundaries, inner-layer framework import bans, max file/function sizes.
4. Add Prettier, Vitest v8 coverage with per-file 90% thresholds on `packages/domain` and `packages/application`, dependency-cruiser, Husky pre-commit (lint-staged) and commit-msg (commitlint).
5. Create every workspace skeleton with `package.json`, `tsconfig.json` and a placeholder `src/index.ts` that states which phase owns it. Add only the tiny pure `PHASE_IDS` module and its test in `packages/domain` so the test and coverage gates are real from day one.
6. Allow `esbuild` as a pnpm built dependency and verify `pnpm verify` passes.

**Tests required**

- Unit: `packages/domain/test/phase-id.test.ts` (phase list and type guard) at 100% coverage of `phase-id.ts`.
- Negative architecture probes (manual or scripted): importing `@conductor/application` from domain fails `boundaries/dependencies`; importing `hono` from domain fails `no-restricted-imports`.
- Gate smoke tests: `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test:coverage`, `pnpm deps:check`, `pnpm build` all pass.

**Definition of done**

- [ ] `pnpm install` succeeds with a committed `pnpm-lock.yaml`.
- [ ] Every workspace exists and builds via `pnpm build` (Turborepo, 11 packages/apps).
- [ ] All six local quality gates pass and are wired as root scripts.
- [ ] Architecture violations are demonstrably rejected by ESLint and dependency-cruiser.

### P0.3 Add GitHub Actions, PR and issue templates and labels

**Goal.** Make quality and the phase protocol enforced by the repository host, not only by convention.

**Files/packages touched**

- `.github/workflows/ci.yml`
- `.github/ISSUE_TEMPLATE/phase.md`, `.github/ISSUE_TEMPLATE/config.yml`, `.github/pull_request_template.md`
- `scripts/setup-labels.sh`

**Interfaces to create**

- CI jobs: `lint` (ESLint + Prettier + dependency-cruiser), `typecheck`, `test` (Vitest coverage gate + coverage artifact), `build`, `e2e` (PR only; detects and runs Playwright when a config exists), `lock-verify` (`scripts/lock.sh verify`, skipped until the lock is bootstrapped).
- Labels: `phase` (`#7C5CFF`), `status:free` (`#22D3EE`), `status:in-progress` (`#FFC857`), `status:blocked` (`#FB7185`), `status:done` (`#34D399`), `needs-human` (`#FBBF24`).

**Tasks**

1. Add CI triggered on pushes to `main` and on pull requests, with concurrency cancellation, read-only permissions, Node 22, pnpm 10.34.10 and frozen lockfile installs.
2. Run lint/format/architecture, typecheck, tests with coverage, and build in parallel jobs. Upload the coverage report.
3. Add the PR-only e2e job: when `playwright.config.ts` or `.js` exists it installs Chromium and runs `pnpm exec playwright test`; otherwise it prints an explicit skip message (the first Playwright suite arrives in P5).
4. Add the `lock-verify` job with `issues: read` using `GITHUB_TOKEN`; it no-ops only while `lock.txt` or `scripts/lock.sh` do not exist yet.
5. Add the phase issue template exactly as specified in Part 2, the PR template with phase/issue links and gate checklist, and an idempotent `scripts/setup-labels.sh`; run it against the repository.

**Tests required**

- Validate workflow YAML syntax and run every CI command locally.
- Verify labels exist with `gh label list` and match the required names/colors.
- Verify the templates render on GitHub and the issue template carries `phase` + `status:free` labels.

**Definition of done**

- [ ] CI workflow exists with lint, typecheck, test+coverage, build, e2e-on-PR and lock verification.
- [ ] Required labels exist on GitHub and can be recreated by `scripts/setup-labels.sh`.
- [ ] PR template and phase issue template are committed.

### P0.4 Write phase plans, lock protocol, scripts, issues and the phase-worker skill

**Goal.** Turn the plan into executable, claimable work: one detailed file and one GitHub issue per phase, a lock index, an optimistic git lock script, issue creation, identity setup and the skill every agent loads.

**Files/packages touched**

- `docs/phases/P0-bootstrap.md` … `P9-hardening.md`, `docs/lock-protocol.md`
- `lock.txt`
- `scripts/lock.sh`, `scripts/create-issues.sh`, `scripts/setup-git-identity.sh` (plus `scripts/setup-labels.sh` from P0.3)
- `.opencode/skills/phase-worker/SKILL.md` and mirror `.claude/skills/phase-worker/SKILL.md`

**Interfaces to create**

- Phase file frontmatter: `id`, `title`, `slug`, `depends_on` (phase-level list used by the lock script and issue generator).
- `lock.txt` row format: `PHASE | ISSUE | STATUS | AGENT_MODEL | CLAIMED_AT_UTC | UPDATED_AT_UTC | BRANCH`; statuses `FREE`, `IN_PROGRESS`, `BLOCKED`, `DONE`.
- `scripts/lock.sh` subcommands: `claim <PHASE>`, `heartbeat <PHASE>`, `block <PHASE> <reason>`, `release <PHASE> [--stale]`, `done <PHASE>`, `verify`, plus helper `sync-issues` and `set-issue <PHASE> <ISSUE>`.
- `scripts/create-issues.sh`: idempotent loop over `docs/phases/*.md`, reads frontmatter and writes an issue per phase with the Part 2 template, recording numbers in `.phase-issues` (gitignored) and syncing `lock.txt` issue columns.
- `scripts/setup-git-identity.sh`: writes/reads `.agent-model` and sets repo-local `user.name` / `user.email`.
- `phase-worker` skill: the exact workflow from Part 3 (identify, sync, choose, claim, test-first subphase loop, git discipline, finish, stuck, hard rules).

**Tasks**

1. Write all ten phase documents expanded in full: goal, dependencies, every subphase with goal, files/packages, interfaces, step-by-step tasks, required tests, acceptance criteria and definition of done; plus the phase-level definition of done.
2. Write `lock.txt` with header comments and one row per phase using placeholders, then record real issue numbers after creating issues.
3. Implement `scripts/lock.sh` with strict bash (`set -euo pipefail`), atomic file rewrites, dependency checks from phase frontmatter, optimistic push/retry for `claim`, and `verify` comparing every row with `gh issue view` (title prefix, label set, open/closed state, completeness and no extra phase issues).
4. Implement `scripts/setup-git-identity.sh`, `scripts/create-issues.sh` (idempotent, dependency issue links resolved from earlier phases) and keep `scripts/setup-labels.sh`.
5. Verify opencode's current official docs for skill and `AGENTS.md` locations before writing. Result at bootstrap: root `AGENTS.md` is correct; project skills live at `.opencode/skills/<id>/SKILL.md` (plural), so write the skill there and mirror it to `.claude/skills/phase-worker/SKILL.md`. Record the deviation from the draft `.opencode/skill/...` path in the P0 issue.
6. Create the ten phase issues with labels `phase` and `status:free`, record issue numbers in `lock.txt`, and update P0's row to reflect the bootstrap claim (`IN_PROGRESS`, model, branch `phase/P0-bootstrap`).
7. Keep the lock workflow documented in `docs/lock-protocol.md` and linked from `AGENTS.md`.

**Tests required**

- `bash -n` syntax check for every script.
- Script tests in a throw-away git clone with a fake `gh` on `PATH`: claim only FREE phases with DONE dependencies; concurrent claim loses cleanly without force-push; heartbeat/block/release/done update only permitted rows; stale takeover requires `--stale`; verify fails on title/label/state/issue-number mismatch.
- `scripts/create-issues.sh` is idempotent (second run creates zero issues) and results in exactly ten phase issues.
- `lock.txt` and issue labels/states agree (`lock.sh verify` passes once P0 is closed).

**Definition of done**

- [ ] `docs/phases/` has P0–P9, each expanded with every required section.
- [ ] `lock.txt` has all ten phases with real issue numbers; P0 is `DONE` after bootstrap and P1–P9 are `FREE`.
- [ ] All scripts are executable, syntax-checked, documented and pass their tests.
- [ ] Exactly ten phase issues exist with titles `[Pn] <title>` and labels `phase`, `status:free` (P0 ends `status:done` and closed).
- [ ] Both skill copies exist, are identical, and are referenced from `AGENTS.md`.

### P0.5 Write ADRs and architecture documentation

**Goal.** Record every foundational decision and make the dependency rule and runtime topology understandable before product code lands.

**Files/packages touched**

- `docs/architecture.md`
- `docs/design-system.md`, `docs/api.md` (foundational notes)
- `docs/adr/README.md`, `docs/adr/template.md`, ADRs `0001`–`0012`

**Interfaces to create**

- Mermaid diagrams in `docs/architecture.md`: system context (Cloud Web, Cloud API, AI engine, Gemini, key pool, Local agent, Local web, WSL/containers, GitHub), clean-architecture layers and dependency direction, phase lifecycle state machine, deployment topology (Cloudflare Workers vs Node/Postgres).
- ADR index covering: monorepo/tooling; clean architecture and ports; dual Workers/Node runtime; D1/Postgres persistence with Drizzle; claim leases + `lock.txt` mirror; SSE + Durable Objects; auth/session/PAT pairing; AI routing and key pool (runtime model discovery, no hard-coded IDs); gamification ledger/anti-abuse; local sandbox/packaging; design system and motion/a11y; quality gates/testing strategy.

**Tasks**

1. Write `docs/architecture.md` with dependency rules, package responsibilities, ports/adapters, composition roots, runtime adapters, phase lifecycle, event flow and security boundaries.
2. Write the ADRs from the decisions in the prompt, each with context, decision, consequences, alternatives considered and status `Accepted`. Note explicitly that model names in the AI plan are logical registry keys resolved through the provider model-list endpoint at runtime; never store guessed concrete model IDs.
3. Write `docs/design-system.md` with the Guild Observatory concept, exact tokens, typography, spacing, radii, themes, motion, Serious Mode, accessibility and Local 3D/2D strategy.
4. Write `docs/api.md` with contract-first API conventions (Zod, OpenAPI, error envelope, auth, rate limits, SSE, idempotency) and the phase in which each endpoint group lands.
5. Confirm official references where reachable; if the Gemini model-list docs are unreachable from the bootstrap environment, record that limitation in the P0 issue and carry the runtime-discovery rule into the AI ADR rather than inventing IDs.

**Tests required**

- Documentation review checklist: all links resolve; Mermaid blocks parse; ADR template and index are complete; architecture rules match `eslint.config.js` and `.dependency-cruiser.cjs`.
- `pnpm format:check` passes (markdown included) and no secrets appear in docs.

**Definition of done**

- [ ] `docs/architecture.md`, `docs/design-system.md`, `docs/api.md` and ADR 0001–0012 are committed.
- [ ] Diagrams cover context, layers, lifecycle and deployment.
- [ ] The ADR for AI explicitly mandates runtime model discovery and refuses hard-coded Gemini model IDs.
- [ ] All quality gates and CI are green after the P0 PR is merged.

## Phase definition of done

- [ ] All P0.1–P0.5 subphases are complete and ticked on issue #1.
- [ ] `pnpm verify` passes locally and all CI jobs are green on `main`.
- [ ] `gh issue list --label phase --state all` lists exactly P0–P9; P0 is closed with `status:done` and a comment linking the merged PR/merge commit.
- [ ] `bash scripts/lock.sh verify` passes; `lock.txt` shows P0 `DONE` and P1–P9 `FREE`.
- [ ] The working tree is clean and everything is pushed.
