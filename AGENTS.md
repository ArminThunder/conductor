# Conductor agent instructions

This file is loaded by opencode from the repository root (the documented project location for
`AGENTS.md`). It applies to every AI agent working in this repository, whatever model or harness
you use.

## First action: load the phase-worker skill

**Before choosing, claiming or implementing any work, load the `phase-worker` skill.**

- opencode: `.opencode/skills/phase-worker/SKILL.md` (skill ID `phase-worker`)
- Claude-style agents: `.claude/skills/phase-worker/SKILL.md`

If your harness does not expose skills automatically, read the `SKILL.md` file directly. It is the
authoritative workflow for syncing, claiming a phase through `lock.txt`, implementing test-first,
committing with your model identity, and closing the phase.

## Non-negotiables

- **TypeScript everywhere**, `strict: true`, no `any` (lint-enforced), ESM only, Node 22 LTS.
- **Clean Architecture:** dependencies point inward.
  `domain ← application ← interface/adapters ← infrastructure/apps`. Domain and application never
  import frameworks, Cloudflare, Node, React, databases or app code. Ports are interfaces owned by
  application; adapters implement them and are wired in each app's hand-written composition root.
- **SOLID, constructor injection only.** No service locator, no DI container, no business logic in
  route handlers or React components. Use the Result type for expected errors; no exceptions for
  control flow.
- **Tests first, always.** Every use case, domain rule and adapter ships with tests. Domain and
  application coverage target is 90%+ lines and the CI gate must pass. Adapters also pass the
  contract tests for their port. Unit tests use fakes/in-memory adapters, never live APIs.
- **Clean code:** functions around 25 lines or less, files around 250 lines or less, named
  constants, early returns, immutable data by default, no dead or commented-out code.
- **Quality gates before closing any phase:**
  `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test:coverage && pnpm test:scripts && pnpm deps:check && pnpm build`.
- **Security:** never commit secrets or real API keys. Gemini keys are encrypted at rest with
  AES-GCM via Web Crypto. Validate every endpoint with Zod. Respect CSRF, rate limits and least
  privilege. Every claim, approval, gift and key usage is audited.

## Identity and git

- Your model name is the exact model name you are running as. Write it to `.agent-model` if that
  file is missing (it is gitignored). Run `scripts/setup-git-identity.sh` to set the repo-local
  `user.name` to that name and `user.email` to `<model-slug>@agents.conductor.local`.
- Never commit with a human's identity. Never rewrite pushed history. Never push directly to `main`
  after P0; open a PR from your `phase/<phase>-<slug>` branch.
- Conventional Commits, small atomic commits, reference the issue with `Refs #N` (do not use
  auto-closing keywords like `Closes #N`; issues close in the documented completion order).

## Phase workflow cheat sheet

1. `git checkout main && git pull --rebase && cat lock.txt && gh issue list --label phase --state all`
2. Choose the lowest-numbered phase that is `FREE` and whose dependencies are `DONE`.
3. `scripts/lock.sh claim <PHASE>` — never edit `lock.txt` by hand.
4. Work one subphase at a time: failing test → implementation → passing gates → tick the issue box
   → `scripts/lock.sh heartbeat <PHASE>` → commit and push.
5. Finish with a PR whose body uses `Refs #<N>`, green CI, and a merge commit (`gh pr merge --merge`;
   squash and rebase-merge are not allowed). After merge, tick every checkbox on the phase issue and
   close it with a summary and merged PR/merge-commit link; then run `scripts/lock.sh done <PHASE>`
   (it validates the closed, ticked issue, syncs `status:done`, and pushes the DONE row) and
   `scripts/lock.sh verify`.

## Map

- Phase plans and acceptance criteria: `docs/phases/P0..P9-*.md`
- Architecture and boundaries: `docs/architecture.md`
- Decisions: `docs/adr/`
- Design direction: `docs/design-system.md`
- API/contract notes: `docs/api.md`
- Lock protocol: `docs/lock-protocol.md`; implementation: `scripts/lock.sh`

If requirements are unclear, stop and ask on the GitHub issue. Do not guess in code.
