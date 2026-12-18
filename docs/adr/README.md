# Architecture decision records

Architecture decision records (ADRs) capture the decisions that shape Conductor and are hard to
reverse later. Every phase must read the relevant ADRs before implementing and add or supersede an
ADR in the same PR when a decision changes.

## Process

1. Copy [`template.md`](template.md) to `NNNN-short-title.md` using the next four-digit number.
2. State the context, the decision in the active voice, consequences (positive and negative) and
   at least one alternative considered.
3. Set status `Proposed` in the PR. The reviewing maintainer sets `Accepted` on merge.
4. Never rewrite the decision text of an accepted ADR. If a decision changes, add a new ADR with
   status `Accepted` that says `Supersedes ADR-NNNN`, and update the old one to
   `Superseded by ADR-NNNN`.
5. Update this index in the same PR.

## Index

| ADR                                                | Title                                                          | Status   | Primary phases |
| -------------------------------------------------- | -------------------------------------------------------------- | -------- | -------------- |
| [0001](0001-monorepo-and-tooling.md)               | Monorepo and tooling                                           | Accepted | P0             |
| [0002](0002-clean-architecture-and-ports.md)       | Clean Architecture, ports and Result                           | Accepted | P0, P1         |
| [0003](0003-dual-runtime-cloud-api.md)             | Dual runtime Cloud API: Cloudflare Workers and Node.js         | Accepted | P2             |
| [0004](0004-persistence-drizzle-d1-postgres.md)    | Persistence with Drizzle on D1 and PostgreSQL                  | Accepted | P2             |
| [0005](0005-claim-leases-and-lock-file.md)         | Claim leases and the `lock.txt` mirror                         | Accepted | P0, P2, P6     |
| [0006](0006-realtime-sse-and-durable-objects.md)   | Realtime SSE and Durable Objects                               | Accepted | P2, P5, P7     |
| [0007](0007-auth-sessions-pat-pairing.md)          | Authentication, sessions, PATs and device pairing              | Accepted | P2, P5, P6     |
| [0008](0008-ai-routing-runtime-discovery.md)       | AI routing, runtime model discovery and the encrypted key pool | Accepted | P3             |
| [0009](0009-gamification-ledger-anti-abuse.md)     | Gamification ledger, economy and anti-abuse                    | Accepted | P4             |
| [0010](0010-local-sandbox-agent-packaging.md)      | Local sandbox, agent adapters, git worker and packaging        | Accepted | P6, P7, P8     |
| [0011](0011-design-system-motion-accessibility.md) | Design system, motion, accessibility and Serious Mode          | Accepted | P5, P7         |
| [0012](0012-quality-gates-and-testing.md)          | Quality gates, contract tests and testing strategy             | Accepted | P0–P9          |

## Decision map

- **Why this repository looks like this:** ADR-0001, ADR-0002, ADR-0012.
- **How Cloud runs on two runtimes:** ADR-0003, ADR-0004, ADR-0006, ADR-0007.
- **How parallel agents claim work safely:** ADR-0005.
- **How AI is called and how user keys are protected:** ADR-0008.
- **How progress is rewarded without abuse:** ADR-0009.
- **How Local stays isolated and ships:** ADR-0010.
- **How the product looks, moves and stays accessible:** ADR-0011.
