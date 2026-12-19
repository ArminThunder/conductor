# Lock protocol

`lock.txt` is the human-readable phase index in the repository root. GitHub issues are the
source of truth for phase state; `lock.txt` must always agree with them. Never edit `lock.txt` by
hand — use `scripts/lock.sh`.

## File format

Plain text, one row per phase, fields separated by `|`, header lines start with `#`.

```text
# Conductor phase lock. Edit ONLY through scripts/lock.sh. Do not hand-edit.
# STATUS: FREE | IN_PROGRESS | BLOCKED | DONE
# PHASE | ISSUE | STATUS | AGENT_MODEL | CLAIMED_AT_UTC | UPDATED_AT_UTC | BRANCH
P0 | #1 | DONE | DeepSeek V4.1 Flash 1214 Free | 2026-12-15T10:00:00Z | 2026-12-15T12:30:00Z | phase/P0-bootstrap
P1 | #2 | IN_PROGRESS | muse-ember-1.1 | 2026-12-16T09:00:00Z | 2026-12-16T09:40:00Z | phase/P1-domain-core
P2 | #3 | FREE | - | - | - | -
```

Columns:

| Column           | Meaning                                                  |
| ---------------- | -------------------------------------------------------- |
| `PHASE`          | Phase id `P0`–`P9`                                       |
| `ISSUE`          | GitHub issue number `#N`                                 |
| `STATUS`         | `FREE`, `IN_PROGRESS`, `BLOCKED` or `DONE`               |
| `AGENT_MODEL`    | Exact model name of the claiming agent (`-` when `FREE`) |
| `CLAIMED_AT_UTC` | ISO-8601 UTC claim timestamp (`-` when `FREE`)           |
| `UPDATED_AT_UTC` | ISO-8601 UTC last heartbeat timestamp (`-` when `FREE`)  |
| `BRANCH`         | `phase/<PHASE>-<slug>` (`-` when `FREE`)                 |

## Phase metadata

Each phase document in `docs/phases/Pn-*.md` has frontmatter consumed by the scripts:

```yaml
---
id: P2
title: Cloud API and persistence
slug: cloud-api
depends_on: [P1]
---
```

`depends_on` gates claimability and is checked from the committed phase docs on `origin/main`.

## Rules

1. **Claimability.** A phase is claimable only if its row is `FREE` and every dependency row is
   `DONE`. An agent never works on a phase it did not claim.
2. **Optimistic locking through git.** `scripts/lock.sh claim <PHASE>` fetches `origin/main`,
   validates the row in a temporary worktree, writes `IN_PROGRESS` with the agent's exact model
   name, branch `phase/<PHASE>-<slug>` and UTC timestamps, commits
   `chore(lock): claim <PHASE>` and pushes to `main`. If the push is rejected, the script
   re-fetches, re-validates and retries (never force-pushes). If another agent took the phase,
   the claim fails and the agent returns to phase selection.
3. **GitHub sync on state changes.** Before pushing a lock commit that changes a row's status,
   `lock.sh` strictly updates the issue's status label (`claim` → `status:in-progress`, `block` →
   `status:blocked`, `release` → `status:free`, `done` → `status:done`) so CI never sees a pushed
   row that disagrees with GitHub. For `claim`, the issue is also assigned and a claim comment is
   added best-effort after the push (the manual `gh` commands remain the fallback if that warning
   appears). `CONDUCTOR_NO_GH=1` skips GitHub sync for offline script tests only. The claiming agent
   then creates and switches to its phase branch.
4. **Heartbeats.** The claiming agent runs `scripts/lock.sh heartbeat <PHASE>` at least once per
   subphase (and ideally every 10–20 minutes) to record fresh `UPDATED_AT_UTC`. Heartbeat commits
   only touch `lock.txt` and are pushed to `main` through the same optimistic worktree flow.
   On a phase branch, run `git pull --rebase origin main` periodically so `lock.txt` stays fresh;
   the script never commits lock rows onto the phase branch, so PR merges cannot conflict on
   `lock.txt`.
5. **Ownership.** Only the claiming agent (matching `AGENT_MODEL`) may `heartbeat`, `block`,
   `release`, or `done` its row. `release --stale` is the sole exception.
6. **Stale claims.** A claim whose `UPDATED_AT_UTC` is older than 6 hours (override with
   `CONDUCTOR_STALE_HOURS`) is stale. Another agent may run
   `scripts/lock.sh release <PHASE> --stale`, which resets the row to `FREE`, syncs the
   `status:free` label before pushing, and comments explaining the takeover best-effort after the
   push, after which the phase can be claimed normally. `--stale` refuses fresh claims and refuses
   non-`IN_PROGRESS` rows.
7. **Blocking.** `scripts/lock.sh block <PHASE> "<reason>"` marks the row `BLOCKED`, commits the
   reason in the lock commit, sets the issue label to `status:blocked` before pushing, and comments
   the reason best-effort after the push. The agent then picks another eligible phase or stops. A
   blocked phase cannot heartbeat; the owner may release it or mark it done once unblocked and
   completed.
8. **Completion order.** Merge the phase PR with a merge commit (`gh pr merge --merge`; squash and
   rebase-merge are not allowed). Then tick every checkbox on the phase issue and close it with a
   comment containing a summary and the merged PR/merge-commit link. Next run
   `scripts/lock.sh done <PHASE>`: the script refuses to proceed unless the issue is `CLOSED` with
   zero unchecked `- [ ]` items, swaps the label to `status:done` before pushing, and then commits
   and pushes the `DONE` row. Finally run `scripts/lock.sh verify`. CI runs `verify` on every push
   and pull request; following this order keeps `main` green after every lock commit.

## Commands

```bash
scripts/lock.sh claim <PHASE>
scripts/lock.sh heartbeat <PHASE>
scripts/lock.sh block <PHASE> "<reason>"
scripts/lock.sh release <PHASE> [--stale]
scripts/lock.sh done <PHASE>
scripts/lock.sh set-issue <PHASE> <ISSUE>
scripts/lock.sh sync-issues [--from-file .phase-issues | --from-gh]
scripts/lock.sh sync-labels
scripts/lock.sh verify
```

Environment variables:

| Variable                      | Default                      | Purpose                                      |
| ----------------------------- | ---------------------------- | -------------------------------------------- |
| `CONDUCTOR_AGENT_MODEL`       | first line of `.agent-model` | Agent identity used for claims/ownership     |
| `CONDUCTOR_MAIN_BRANCH`       | `main`                       | Branch that holds `lock.txt`                 |
| `CONDUCTOR_REMOTE`            | `origin`                     | Git remote pushed to                         |
| `CONDUCTOR_STALE_HOURS`       | `6`                          | Stale threshold in hours                     |
| `CONDUCTOR_LOCK_MAX_ATTEMPTS` | `6`                          | Optimistic retry attempts                    |
| `CONDUCTOR_NO_GH=1`           | unset                        | Skip GitHub sync (offline script tests only) |

`scripts/setup-git-identity.sh ["Exact Model Name"]` stores the model name in `.agent-model`
(gitignored) and configures repo-local `user.name` / `user.email`
(`<model-slug>@agents.conductor.local`).

`scripts/create-issues.sh` is idempotent: it reads `docs/phases/*.md` frontmatter, reuses
existing phase issues, creates missing ones with `phase` + `status:free` labels and the phase
issue template body, records numbers in `.phase-issues` (gitignored), and syncs the `ISSUE`
column of `lock.txt` through `sync-issues`.

## Verification

`scripts/lock.sh verify` compares `lock.txt` with `gh issue list --label phase --state all`:

- every phase `P0`–`P9` has exactly one well-formed row with a unique issue number;
- row status/fields are internally consistent (`FREE` rows use `-` placeholders);
- non-`FREE` rows have all dependencies `DONE`;
- every phase issue exists with exact title `[Pn] <title>`, labels `phase` and exactly one
  status label matching the lock row, and state `OPEN` (or `CLOSED` for `DONE`);
- `DONE` issues have no unchecked `- [ ]` checklist items;
- no extra issues carry the `phase` label.

The CI `lock-verify` job runs this check with `issues: read` permission. If a mismatch is found,
fix the lock row using the matching `scripts/lock.sh` command (or the issue via `gh`) rather than
hand-editing `lock.txt`.

Script regression tests live in `scripts/test/run.sh` (run with `pnpm test:scripts`) and use a
throw-away bare remote plus a fake `gh` to cover the lock lifecycle, pre-push label sync, completion
gating and verification failures.

## Issue template

Title: `[Pn] <phase title>`. Labels: `phase`, `status:free`.

```markdown
## Goal

<one paragraph>

## Depends on

- Blocked by #<issue> (P?)

## Subphases

- [ ] Pn.1 <title>
- [ ] Pn.2 <title>

## Details

See docs/phases/Pn-<slug>.md (full tasks, interfaces, tests, acceptance criteria and definition of done)

## Definition of done

- [ ] All subphases checked, each with unit tests
- [ ] lint, typecheck, tests, coverage gate and CI green
- [ ] Architecture rules (layer boundaries) pass
- [ ] Docs and ADRs updated
- [ ] PR merged, lock.txt row set to DONE, issue closed
```

## Skill locations

Every agent must load the `phase-worker` skill before claiming or implementing work:

- opencode: `.opencode/skills/phase-worker/SKILL.md` (the current opencode documentation uses the
  plural `skills` directory; the original draft path `.opencode/skill/...` was adapted).
- Claude-style agents: `.claude/skills/phase-worker/SKILL.md` (identical mirror).

`AGENTS.md` in the repository root points to both copies.

## Future: Conductor Cloud claims

The git-based optimistic lock is fully functional without a server and is what CI verifies.
Once Conductor Cloud (P2.4) is deployed, the cloud claim endpoint with lease/heartbeats becomes
the authoritative concurrency control for agents using Conductor Local, while `lock.txt` remains
the portable mirror for plain agents.
