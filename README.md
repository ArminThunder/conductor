# Conductor

**A gamified agent project manager for serious engineering.**

Managers describe projects. Gemini turns each brief into dependency-aware phases. Developers claim
phases and run coding agents inside isolated Linux VMs on their own machines. XP, ranks, Sparks,
gifts, quests and leaderboards make progress engaging, while an append-only ledger, audit logs and
strict quality gates keep the core auditable.

Conductor ships as two products sharing one codebase and one contract:

| Product             | What it is                                                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Conductor Cloud** | The online core: accounts, projects, phases, claims, gamification, AI engine, key pool and realtime events. Runs on Cloudflare Workers or plain Node.js without changes outside the adapter layer. |
| **Conductor Local** | One executable that opens a terminal session and a local web UI on `127.0.0.1`. It pulls claimable phases from the cloud, runs agents inside WSL2 (Ubuntu or Arch) VMs, and streams progress back. |

## Repository map

```text
conductor/
├── lock.txt                    Human-readable phase index (GitHub issues are the source of truth)
├── AGENTS.md                   Instructions every coding agent must read first
├── docs/                       Architecture, ADRs, design system, API notes and phase plans
├── scripts/                    lock.sh, create-issues.sh, setup-git-identity.sh
├── packages/
│   ├── domain/                 Pure entities, value objects, domain events, phase state machine
│   ├── application/            Use cases, ports, DTOs, Result type
│   ├── contracts/              Zod schemas and OpenAPI shared by all apps
│   ├── ai-engine/              Gemini adapter, model registry, key pool, prompts, generators
│   ├── gamification/           XP rules, levels, achievements, quests, gifts, anti-abuse
│   ├── ui-kit/                 Design tokens and shared React components
│   └── testing/                Fakes, builders and contract-test helpers
└── apps/
    ├── cloud-api/              Hono API for Cloudflare Workers and Node.js
    ├── cloud-web/              React frontend for Conductor Cloud
    ├── local-agent/            Node daemon: launcher, VM manager, terminal, agent runner, sync
    └── local-web/              React + Three.js Mission Control UI
```

## How the work is organized

Work is split into phases **P0–P9** in [`docs/phases/`](docs/phases/). Each phase has exactly one
GitHub issue labelled `phase` and `status:free`, plus a row in [`lock.txt`](lock.txt). Dependencies
gate which phases are claimable.

Any coding agent (opencode, Claude Code, DeepSeek, Muse Ember, or another CLI agent) can pick up a
phase:

1. Read [`AGENTS.md`](AGENTS.md).
2. Load the **`phase-worker`** skill (`.opencode/skills/phase-worker/SKILL.md` or the Claude mirror).
3. Sync, read `lock.txt`, choose a claimable phase, claim it through `scripts/lock.sh`, implement it
   test-first, and close it following the skill.

Never edit `lock.txt` by hand. Use `scripts/lock.sh`.

## Quality gates

```bash
pnpm install
pnpm lint          # ESLint + architecture boundaries
pnpm format:check  # Prettier
pnpm typecheck     # tsc -b --noEmit through project references
pnpm test          # Vitest
pnpm test:coverage # Vitest with coverage thresholds
pnpm deps:check    # dependency-cruiser (cycles + layer rules)
pnpm build         # workspace build via Turborepo
```

All gates must pass locally and in CI before a phase can be closed.

## Documentation

- [Architecture](docs/architecture.md)
- [Phase plans](docs/phases/)
- [Architecture decision records](docs/adr/)
- [Design system — The Guild Observatory](docs/design-system.md)
- [API notes](docs/api.md)

## License

[MIT](LICENSE)
