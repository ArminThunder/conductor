# ADR-0005: Claim leases and the `lock.txt` mirror

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P0, P2, P6

## Context

Several AI agents (opencode, Claude Code, generic CLIs) and humans may work on Conductor at the same
time. Two agents must never build the same phase concurrently, abandoned work must become
claimable again, and every state change must be auditable. Plain coding agents that only have git
and GitHub access cannot call a Cloud API, while Conductor Local agents pair with Cloud and need
the Cloud API to be authoritative for claims, lease expiry and realtime updates.

## Decision

We will use two cooperating mechanisms with one lifecycle model:

**Cloud claim leases (authoritative for API clients and Conductor Local):**

- A claim is a lease with a configurable TTL. `ClaimLeasePort` exposes `acquire`, `renew`,
  `release`, `inspect` and `sweepExpired`.
- Exactly one active claim per phase is enforced by a partial unique index in D1/Postgres and,
  on Workers, serialized through `ClaimLeaseDurableObject` keyed by phase id. Concurrent claims
  return `201` for exactly one caller and `409 claim_conflict` for the rest.
- `POST /api/v1/phases/:id/heartbeat` renews the lease only for the current owner. Missing
  heartbeats expire; an idempotent sweep job emits `PhaseAbandoned`/lease-expired events and
  audit entries. Claims are subject to the domain state machine: a phase is claimable only when
  published, not blocked, otherwise unclaimed, and every dependency is `done`; an expired claim
  returns the phase to claimable state.
- Every claim, heartbeat, release, sweep and transition is appended to `audit_logs`.

**Git lock mirror (portable for plain agents and a visible index for humans):**

- `lock.txt` has one `PHASE | ISSUE | STATUS | AGENT_MODEL | CLAIMED_AT_UTC | UPDATED_AT_UTC |
BRANCH` row per phase `P0`–`P9` with statuses `FREE`, `IN_PROGRESS`, `BLOCKED`, `DONE`.
- `scripts/lock.sh` is the only writer. `claim <PHASE>` fetches `origin/main`, validates
  claimability (row `FREE`, all dependencies `DONE` from phase frontmatter, working tree clean)
  in a temporary detached worktree, writes `IN_PROGRESS`, commits
  `chore(lock): claim <PHASE>` and pushes to `main`. If the push is rejected it re-fetches,
  re-validates and retries up to `CONDUCTOR_LOCK_MAX_ATTEMPTS`; it never force-pushes and never
  writes lock rows on phase branches. If another agent won, the claim fails cleanly.
- Ownership rules: only the claiming `AGENT_MODEL` may `heartbeat`, `block`, `release` or `done`
  its row. A claim whose `UPDATED_AT_UTC` is older than `CONDUCTOR_STALE_HOURS` (default 6) is
  stale and any agent may `release <PHASE> --stale`; the script refuses fresh or non-`IN_PROGRESS`
  rows and records the takeover in the commit and issue comment.
- GitHub issues are the human-facing source of truth and are kept in sync: before pushing any
  status-changing lock commit, `lock.sh` strictly updates the issue's status label (and for `done`
  verifies the issue is closed with all checklists ticked); assignment and comments remain
  best-effort after the push. `CONDUCTOR_NO_GH=1` skips GitHub sync for offline script tests only.
  `lock.sh verify` (also a CI job) fails on any mismatch in title, labels, state, dependencies,
  checklist completeness or extra `phase` issues. `scripts/create-issues.sh` is idempotent and writes
  `.phase-issues` for issue numbers.
- Completion happens only after the PR is merged with a merge commit: tick all checkboxes on the
  phase issue and close it with a summary and merged PR/commit link, then
  `scripts/lock.sh done <PHASE>` validates that closed and fully ticked state, moves the row to
  `DONE` with `status:done` synced before the push, and `scripts/lock.sh verify` confirms lock and
  issues agree.
- **Conductor Local** treats the Cloud API as authoritative for claims/leases, keeps its clone's
  `lock.txt` row aligned through `scripts/lock.sh` executed inside the sandbox, and submits
  evidence to Cloud rather than claiming locally.

## Consequences

### Positive

- Plain git-only agents get an atomic, auditable claim protocol with no server.
- Users can see the whole phase state in one text file and one issue list.
- Cloud clients get lease expiry, heartbeats, realtime updates and database-backed uniqueness.
- Lock commits touch only `lock.txt` on `main`, so phase branches rarely conflict on it.

### Negative / costs

- Two representations must agree; `lock.sh verify` in CI catches drift.
- Direct lock commits to `main` bypass PR review by design; they are restricted to lock mutations
  produced by the script and validated by CI.
- A plain agent that dies leaves a row `IN_PROGRESS` until the 6-hour stale threshold or a manual
  release; stale takeover is intentionally conservative.
- Concurrent lock pushes rely on optimistic retry; occasional retries are expected.

## Alternatives considered

- **GitHub issue assignment as the lock** — no atomic compare-and-swap, no lease, hard to script
  deterministically.
- **External lock service (Redis/etcd)** — extra infrastructure for a public repo whose agents
  already have git access.
- **No git mirror, Cloud only** — plain agents and repository browsers lose transparency; also
  breaks CI verification of issue ↔ phase alignment.
- **Auto-resolving lock conflicts** — rejected; conflicts must trigger re-validation of the row
  so two agents never both believe they own a phase.

## Compliance and verification

- `scripts/lock.sh verify` in CI and locally; issue/lock contract documented in
  [`docs/lock-protocol.md`](../lock-protocol.md).
- Script test harness: committed `scripts/test/run.sh` (run in CI and by `pnpm test:scripts`) with
  a throw-away bare remote + fake `gh` covering claim gating, ownership, concurrent claims (one
  winner, no force-push), block/release/stale takeover, pre-push label sync, completion gating,
  verify failures and `create-issues.sh` idempotency.
- API integration tests: concurrent claim attempts yield one `201` and `N-1` `409` results on both
  Durable Object and database lease adapters; sweep idempotency.

## Links

- [`lock.txt`](../../lock.txt)
- [`docs/lock-protocol.md`](../lock-protocol.md)
- [`scripts/lock.sh`](../../scripts/lock.sh)
- [ADR-0006](0006-realtime-sse-and-durable-objects.md)
