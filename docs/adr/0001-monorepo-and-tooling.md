# ADR-0001: Monorepo and tooling

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P0

## Context

Conductor ships two products (Cloud and Local) that share domain rules, transport contracts and a
design system. Multiple AI agents and humans work in parallel on separate phase branches. They need
one source of truth, identical quality gates locally and in CI, and predictable boundaries so a
change in one workspace cannot silently break another. Contributors use Windows, Linux and macOS,
while both runtimes target Node 22 LTS and modern browsers.

## Decision

We will use a single **pnpm + Turborepo** monorepo with workspaces under `packages/*` and
`apps/*`, `pnpm@10.34.10` pinned through `packageManager`, Node `>=22`, and a committed
`pnpm-lock.yaml`.

- **Language and modules:** TypeScript 5.9 everywhere, ESM only (`"type": "module"`), strict base
  config with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax` and
  `isolatedModules`. Workspace packages are named `@conductor/*` and export source first
  (`src/index.ts`) for bundlers/Vitest, with `tsc -b` project references for builds.
- **Linting:** ESLint 9 flat config with `typescript-eslint` strict and stylistic type-checked
  presets, `@typescript-eslint/no-explicit-any: error`, explicit type imports,
  `eslint-plugin-boundaries` for layer rules, and size limits (`max-lines` 250,
  `max-lines-per-function` 25, skipped for tests).
- **Formatting:** Prettier with a committed config; `pnpm format:check` is a gate.
- **Testing:** Vitest 3 with `@vitest/coverage-v8`; coverage thresholds are configured per file for
  inner layers (ADR-0012).
- **Architecture:** `dependency-cruiser` complements ESLint boundaries with cycle detection and
  inner-layer purity rules.
- **Git hygiene:** Husky pre-commit runs `lint-staged`; commit-msg runs commitlint with
  Conventional Commits. Agent commits use the repo-local identity from
  `scripts/setup-git-identity.sh`.
- **Gates:** root scripts `lint`, `format:check`, `typecheck`, `test:coverage`, `deps:check`,
  `build`, composed into `pnpm verify`. CI runs the same commands with a frozen lockfile.

## Consequences

### Positive

- One install, one lockfile and one set of gates for every package and app.
- Strict compiler and lint settings make cross-layer drift and `any` leaks fail fast.
- Turborepo caches builds and gives room for task graphs as the workspace grows.
- Source-first exports keep tests fast and avoid a build step before every test run.

### Negative / costs

- pnpm's strict `node_modules` layout and the allow-list for build scripts require occasional
  maintenance (for example `esbuild` is the only allowed build dependency at bootstrap).
- Type-checked ESLint over the whole monorepo is slower than untyped lint; caching and CI
  parallelism offset this.
- The pinned tool chain must be upgraded deliberately rather than automatically.

## Alternatives considered

- **Nx** — heavier configuration and plugin surface than the task graph needs at this stage.
- **Separate repositories per product** — would duplicate contracts and let Cloud/Local drift.
- **Single-package repo** — erodes boundaries that are central to ADR-0002.
- **Bun / npm / Yarn** — pnpm's content-addressed store, strictness and workspace support are
  already proven for this layout; changing package managers adds migration cost for no gain.
- **Non-strict TypeScript or relaxed lint** — rejected; agents need the compiler and lint rules
  to catch mistakes that reviews cannot scale to catch.

## Compliance and verification

- Root configuration files: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`,
  `eslint.config.js`, `.prettierrc.json`, `vitest.config.ts`, `.dependency-cruiser.cjs`,
  `commitlint.config.cjs`, `.lintstagedrc.json`, `.husky/*`.
- `pnpm verify` must pass locally and in `.github/workflows/ci.yml` before any phase closes.
- Phase-worker skill and `AGENTS.md` require conventional commits and green gates.

## Links

- [`AGENTS.md`](../../AGENTS.md)
- [`docs/architecture.md`](../architecture.md)
- [ADR-0002](0002-clean-architecture-and-ports.md)
- [ADR-0012](0012-quality-gates-and-testing.md)
