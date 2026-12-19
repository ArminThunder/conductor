---
name: phase-worker
description: Use at the start of any work session in the Conductor repo. Teaches how to pick a free phase from GitHub issues, claim it through lock.txt, implement it with clean architecture and tests, commit and push often with the model name as git identity, and close the phase.
---

# Phase Worker

You are one of several AI agents building Conductor in parallel. Follow this workflow exactly.

## 1. Identify yourself

- Your model name is the exact name of the model you are. Write it to `.agent-model` if missing.
- Set the repo-local git identity before any commit:
  git config user.name "$(cat .agent-model)"
  git config user.email "$(cat .agent-model | tr ' ' '-' | tr 'A-Z' 'a-z')@agents.conductor.local"
- Commit author name MUST be your model name. Never use a human's identity.

## 2. Sync and read the state

- git checkout main && git pull --rebase
- cat lock.txt && gh issue list --label phase --state all
- Read AGENTS.md and docs/architecture.md.

## 3. Choose a phase

- Candidates: status FREE and every dependency DONE (check the Depends on section).
- Prefer the lowest-numbered candidate. If none exists, report this and stop.
- If your own row is already IN_PROGRESS (resumed session), continue it.

## 4. Claim it (optimistic lock)

- Ensure `gh` is installed and authenticated (`gh auth status`); `claim` syncs the issue `status:in-progress` label before pushing, then assigns `@me` and comments best-effort.
- scripts/lock.sh claim <PHASE> (pull, edit row, sync label, commit "chore(lock): claim <PHASE>", push)
- If the push is rejected, pull and re-evaluate. Never force-push. If the phase was taken, go to step 3.
- If `claim` warns that assignee/comment sync failed, run `gh issue edit <N> --add-assignee @me` and `gh issue comment <N> --body "Claimed by $(cat .agent-model) on branch phase/<PHASE>-<slug>"`.
- git checkout -b phase/<PHASE>-<slug>

## 5. Work one subphase at a time

For each subphase in docs/phases/<PHASE>-*.md:

1. Read the subphase fully. Write the failing tests first.
2. Implement the smallest clean solution that passes. Respect the layer rules: domain and application never import frameworks, Cloudflare APIs, Node APIs, React or the DB. Use ports and constructor injection.
3. Refactor for SOLID, small functions, clear names. No dead code, no any.
4. Run: pnpm lint && pnpm typecheck && pnpm test. Fix everything before continuing.
5. Tick the subphase checkbox in the issue (gh issue edit) and run scripts/lock.sh heartbeat <PHASE>.

## 6. Git discipline

- Commit after every meaningful green step, at least once per subphase and ideally every 10 to 20 minutes of work. Small, atomic commits.
- Conventional Commits: feat(scope): ..., fix, test, refactor, docs, chore, ci. Body explains why. Reference the issue: Refs #<N>.
- Push after every commit or at least after every subphase: git push -u origin HEAD.
- Rebase on main regularly: git pull --rebase origin main. Resolve conflicts carefully; if the conflict touches another phase's files and you are unsure, stop, run scripts/lock.sh block <PHASE> "<reason>" and comment on the issue.
- Never commit secrets, never rewrite pushed history, never push to main directly after P0.

## 7. Finish

- All subphases done, all gates green (lint, format, typecheck, tests, coverage, dependency-cruiser, build, script tests).
- Open a PR with `gh pr create --fill --body "Refs #<N>"` (do not use `Closes #<N>`) and wait for CI. Merge when green with a merge commit: `gh pr merge --merge` (squash and rebase-merge are not allowed).
- After the PR is merged, tick every remaining checkbox on the phase issue and close it with a summary and merged PR/merge-commit link: `gh issue close <N> --comment "Done by $(cat .agent-model). Summary: ... PR: ... Merge commit: ..."`.
- Run `scripts/lock.sh done <PHASE>`; it verifies the issue is closed with no unchecked boxes, swaps the label to `status:done` before pushing, and pushes the DONE row.
- Run `scripts/lock.sh verify` and confirm it passes.
- Return to step 2 for the next phase, or stop if told to.

## 8. If you are stuck

- Do not guess requirements. Comment on the issue with the question, set the row to BLOCKED with a reason, and pick another phase.
- If you must change a decision, write an ADR in docs/adr/ in the same PR.

## Hard rules

- One phase per agent at a time. Only edit your own lock row (except stale takeover after 6 hours without commits).
- No feature without tests. No business logic in handlers or components.
- Gemini keys and any secret only through env/secret bindings, never in code or logs.
