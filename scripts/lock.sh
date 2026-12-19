#!/usr/bin/env bash
# Conductor phase lock CLI.
#
# lock.txt is a human-readable mirror of the phase GitHub issues. Never edit it
# by hand: every change goes through this script, which records an atomic commit
# on origin/main and pushes it optimistically (re-reading and re-validating on
# contention, never force-pushing).
#
# Commands:
#   claim <PHASE>                 Claim a FREE phase whose dependencies are DONE
#   heartbeat <PHASE>             Touch UPDATED_AT_UTC for your active claim
#   block <PHASE> <reason>        Mark your active claim BLOCKED with a reason
#   release <PHASE> [--stale]     Release your claim (or a stale claim >6h old)
#   done <PHASE>                  Mark your claim DONE (issue must be closed and ticked)
#   set-issue <PHASE> <ISSUE>     Set the ISSUE column in the local lock.txt
#   sync-issues [--from-file F | --from-gh]
#                                 Sync ISSUE columns from .phase-issues or gh
#   sync-labels                   Best-effort reconcile GitHub status labels
#   verify                        Compare lock.txt with GitHub issues (CI)
#
# Environment overrides:
#   CONDUCTOR_AGENT_MODEL   Agent model name (default: first line of .agent-model)
#   CONDUCTOR_MAIN_BRANCH   Main branch name (default: main)
#   CONDUCTOR_REMOTE        Git remote (default: origin)
#   CONDUCTOR_STALE_HOURS   Stale claim threshold in hours (default: 6)
#   CONDUCTOR_LOCK_MAX_ATTEMPTS  Push retry attempts (default: 6)
#   CONDUCTOR_NO_GH=1       Skip GitHub sync hooks (offline script tests only)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LOCK_FILE="$ROOT_DIR/lock.txt"
PHASES_DIR="$ROOT_DIR/docs/phases"
MAIN_BRANCH="${CONDUCTOR_MAIN_BRANCH:-main}"
REMOTE="${CONDUCTOR_REMOTE:-origin}"
STALE_HOURS="${CONDUCTOR_STALE_HOURS:-6}"
MAX_ATTEMPTS="${CONDUCTOR_LOCK_MAX_ATTEMPTS:-6}"
ISSUES_FILE="$ROOT_DIR/.phase-issues"

die() {
  echo "lock.sh: $*" >&2
  exit 1
}

usage() {
  sed -n '2,27p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

now_utc() {
  date -u +%Y-%m-%dT%H:%M:%SZ
}

current_model() {
  local model="${CONDUCTOR_AGENT_MODEL:-}"
  if [[ -z "$model" && -f "$ROOT_DIR/.agent-model" ]]; then
    model="$(tr -d '\r' < "$ROOT_DIR/.agent-model" | head -n 1 | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  fi
  [[ -n "$model" ]] || die "Agent model not found. Write your exact model name to .agent-model or set CONDUCTOR_AGENT_MODEL."
  printf '%s' "$model"
}

validate_phase() {
  local phase="${1:-}"
  [[ "$phase" =~ ^P[0-9]$ ]] || die "Phase must look like P0..P9 (got '${phase}')."
  [[ "$phase" =~ ^P[0-9]$ ]]
}

normalize_issue() {
  local raw="${1:-}"
  raw="${raw// /}"
  raw="${raw#\#}"
  [[ "$raw" =~ ^[0-9]+$ ]] || die "Issue must be a number like 12 or #12 (got '${1:-}')."
  printf '#%s' "$raw"
}

# meta_field <phase> <field> [phases_dir]
meta_field() {
  node - "${3:-$PHASES_DIR}" "$1" "$2" <<'NODE'
const fs = require('fs');
const path = require('path');
const [dir, phase, field] = process.argv.slice(2);
const file = fs
  .readdirSync(dir)
  .find((name) => name.startsWith(`${phase}-`) && name.endsWith('.md'));
if (!file) {
  console.error(`No phase document found for ${phase} in ${dir}`);
  process.exit(1);
}
const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
const match = text.match(/^---\n([\s\S]*?)\n---/);
if (!match) {
  console.error(`Missing frontmatter in ${file}`);
  process.exit(1);
}
const line = match[1].split('\n').find((entry) => entry.startsWith(`${field}:`));
if (!line) {
  console.error(`Missing frontmatter field '${field}' in ${file}`);
  process.exit(1);
}
let value = line.slice(field.length + 1).trim();
if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1).trim();
process.stdout.write(value);
NODE
}

# phase_deps <phase> [phases_dir] -> space-separated dependency phase ids
phase_deps() {
  local raw
  raw="$(meta_field "$1" depends_on "${2:-$PHASES_DIR}")"
  printf '%s' "$raw" | tr ',' ' ' | xargs 2>/dev/null || true
}

# row_field <lock_file> <phase> <field_number 1..7>
row_field() {
  node - "$1" "$2" "$3" <<'NODE'
const fs = require('fs');
const [file, phase, index] = process.argv.slice(2);
const lines = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
const matches = lines.filter((line) => line.startsWith(`${phase} |`) || line.startsWith(`${phase}|`));
if (matches.length !== 1) {
  console.error(`Expected exactly one lock row for ${phase} in ${file}, found ${matches.length}`);
  process.exit(1);
}
const fields = matches[0].split('|').map((field) => field.trim());
if (fields.length !== 7) {
  console.error(`Malformed lock row for ${phase}: ${matches[0]}`);
  process.exit(1);
}
process.stdout.write(fields[Number(index) - 1]);
NODE
}

# update_row <lock_file> <phase> <status> <model> <claimed> <updated> <branch>
update_row() {
  node - "$@" <<'NODE'
const fs = require('fs');
const [file, phase, status, model, claimed, updated, branch] = process.argv.slice(2);
const allowed = ['FREE', 'IN_PROGRESS', 'BLOCKED', 'DONE'];
if (!allowed.includes(status)) {
  console.error(`Invalid status '${status}'`);
  process.exit(1);
}
for (const value of [model, claimed, updated, branch]) {
  if (value.includes('|') || /[\r\n]/.test(value)) {
    console.error(`Lock field values must not contain '|' or newlines: '${value}'`);
    process.exit(1);
  }
}
const original = fs.readFileSync(file, 'utf8');
const eol = '\n';
const lines = original.replace(/\r\n/g, '\n').split('\n');
let matches = 0;
const output = lines.map((line) => {
  if (!(line.startsWith(`${phase} |`) || line.startsWith(`${phase}|`))) return line;
  matches += 1;
  const fields = line.split('|').map((field) => field.trim());
  if (fields.length !== 7) {
    console.error(`Malformed lock row for ${phase}: ${line}`);
    process.exit(1);
  }
  fields[2] = status;
  fields[3] = model;
  fields[4] = claimed;
  fields[5] = updated;
  fields[6] = branch;
  return fields.join(' | ');
});
if (matches !== 1) {
  console.error(`Expected exactly one lock row for ${phase} in ${file}, found ${matches}`);
  process.exit(1);
}
while (output.length > 0 && output[output.length - 1] === '') output.pop();
fs.writeFileSync(file, `${output.join(eol)}${eol}`, 'utf8');
NODE
}

# update_issue <lock_file> <phase> <#issue>
update_issue() {
  node - "$@" <<'NODE'
const fs = require('fs');
const [file, phase, issue] = process.argv.slice(2);
if (!/^#\d+$/.test(issue)) {
  console.error(`Invalid normalized issue '${issue}'`);
  process.exit(1);
}
const original = fs.readFileSync(file, 'utf8');
const lines = original.replace(/\r\n/g, '\n').split('\n');
let matches = 0;
const output = lines.map((line) => {
  if (!(line.startsWith(`${phase} |`) || line.startsWith(`${phase}|`))) return line;
  matches += 1;
  const fields = line.split('|').map((field) => field.trim());
  if (fields.length !== 7) {
    console.error(`Malformed lock row for ${phase}: ${line}`);
    process.exit(1);
  }
  fields[1] = issue;
  return fields.join(' | ');
});
if (matches !== 1) {
  console.error(`Expected exactly one lock row for ${phase} in ${file}, found ${matches}`);
  process.exit(1);
}
while (output.length > 0 && output[output.length - 1] === '') output.pop();
fs.writeFileSync(file, `${output.join('\n')}\n`, 'utf8');
NODE
}

gh_try() {
  [[ "${CONDUCTOR_NO_GH:-0}" == "1" ]] && return 0
  command -v gh >/dev/null 2>&1 || return 0
  local out
  if ! out="$(gh "$@" 2>&1)"; then
    echo "lock.sh: warning: gh $1 $2 failed (ignored): $out" >&2
  fi
  return 0
}

require_gh() {
  command -v gh >/dev/null 2>&1 || die "gh CLI not found; GitHub sync is required before pushing lock state changes (set CONDUCTOR_NO_GH=1 only for offline script tests)."
}

sync_status_label() {
  local issue_num="$1" target="$2"
  require_gh
  local label remove=()
  for label in status:free status:in-progress status:blocked status:done; do
    [[ "$label" == "$target" ]] || remove+=("$label")
  done
  local remove_csv
  remove_csv="$(IFS=,; echo "${remove[*]}")"
  local out
  if ! out="$(gh issue edit "$issue_num" --add-label "$target" --remove-label "$remove_csv" 2>&1)"; then
    die "could not set $target on issue #$issue_num: $out"
  fi
}

hook_claim() {
  sync_status_label "${2#\#}" "status:in-progress"
}

hook_block() {
  sync_status_label "${2#\#}" "status:blocked"
}

hook_release() {
  sync_status_label "${2#\#}" "status:free"
}

hook_done() {
  local phase="$1" issue="$2"
  local num="${issue#\#}"
  require_gh
  local issues_file err_file
  issues_file="$(mktemp "${TMPDIR:-/tmp}/conductor-done.XXXXXX")"
  err_file="$(mktemp "${TMPDIR:-/tmp}/conductor-done-err.XXXXXX")"
  if ! gh issue list --label phase --state all --limit 200 --json number,state,body,labels >"$issues_file" 2>"$err_file"; then
    local out
    out="$(cat "$err_file")"
    rm -f "$issues_file" "$err_file"
    die "could not read phase issues from GitHub: $out"
  fi
  rm -f "$err_file"
  local status=0
  node - "$issues_file" "$num" "$phase" <<'NODE' || status=$?
const fs = require('fs');
const [issuesFile, issueNumber, phase] = process.argv.slice(2);
let issues;
try {
  issues = JSON.parse(fs.readFileSync(issuesFile, 'utf8'));
} catch (error) {
  console.error(`lock.sh: could not parse GitHub phase issues: ${error.message}`);
  process.exit(1);
}
if (!Array.isArray(issues)) {
  console.error('lock.sh: GitHub phase issue list is not an array.');
  process.exit(1);
}
const issue = issues.find((item) => Number(item.number) === Number(issueNumber));
if (!issue) {
  console.error(`lock.sh: issue #${issueNumber} for ${phase} was not found among phase issues.`);
  process.exit(1);
}
if (issue.state !== 'CLOSED') {
  console.error(
    `lock.sh: issue #${issueNumber} for ${phase} is ${issue.state}; tick all boxes and close it with a completion summary before marking ${phase} DONE.`,
  );
  process.exit(1);
}
const unchecked = (issue.body || '').split('\n').filter((line) => /^\s*- \[ \]/.test(line));
if (unchecked.length > 0) {
  console.error(
    `lock.sh: issue #${issueNumber} for ${phase} has ${unchecked.length} unchecked checklist item(s), e.g. '${unchecked[0].trim()}'; tick all boxes before marking ${phase} DONE.`,
  );
  process.exit(1);
}
NODE
  rm -f "$issues_file"
  (( status == 0 )) || exit "$status"
  sync_status_label "$num" "status:done"
}

cleanup_worktree() {
  local wt="$1" parent="$2"
  git -C "$ROOT_DIR" worktree remove --force "$wt" >/dev/null 2>&1 || true
  rm -rf "$parent" >/dev/null 2>&1 || true
  git -C "$ROOT_DIR" worktree prune >/dev/null 2>&1 || true
}

sync_local_main() {
  local branch
  branch="$(git -C "$ROOT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  [[ "$branch" == "$MAIN_BRANCH" ]] || return 0
  if ! git -C "$ROOT_DIR" diff --quiet || ! git -C "$ROOT_DIR" diff --cached --quiet; then
    return 0
  fi
  git -C "$ROOT_DIR" fetch "$REMOTE" "$MAIN_BRANCH" >/dev/null 2>&1 || return 0
  if ! git -C "$ROOT_DIR" merge --ff-only FETCH_HEAD >/dev/null 2>&1; then
    echo "lock.sh: warning: local $MAIN_BRANCH could not be fast-forwarded; run 'git pull --ff-only'." >&2
  fi
  return 0
}

# run_lock_mutation <phase> <commit_subject> <commit_body> <mutator_function> [pre_push_hook]
# The mutator runs in a subshell against a temporary worktree of origin/main and
# receives: <lock_file> <phase> <worktree_dir>. It must update the lock file.
# The optional pre_push_hook runs (unless CONDUCTOR_NO_GH=1) after the lock
# commit is created and before it is pushed, receiving: <phase> <issue> <worktree_dir>.
# Sets LAST_ISSUE (e.g. #12) on success for best-effort GitHub sync.
LAST_ISSUE=""
run_lock_mutation() {
  local phase="$1" subject="$2" body="$3" mutator="$4" pre_push="${5:-}"
  local attempt=0
  while (( attempt < MAX_ATTEMPTS )); do
    attempt=$((attempt + 1))
    if ! git -C "$ROOT_DIR" fetch "$REMOTE" "$MAIN_BRANCH" >/dev/null 2>&1; then
      die "Failed to fetch $REMOTE/$MAIN_BRANCH. Check the remote and network."
    fi
    local base_sha
    base_sha="$(git -C "$ROOT_DIR" rev-parse FETCH_HEAD)"
    local parent wt
    parent="$(mktemp -d "${TMPDIR:-/tmp}/conductor-lock.XXXXXX")"
    wt="$parent/wt"
    if ! git -C "$ROOT_DIR" worktree add --detach "$wt" "$base_sha" >/dev/null 2>&1; then
      rm -rf "$parent"
      git -C "$ROOT_DIR" worktree prune >/dev/null 2>&1 || true
      die "Could not create a temporary git worktree (is the repository healthy?)."
    fi
    if ! ( "$mutator" "$wt/lock.txt" "$phase" "$wt" ); then
      cleanup_worktree "$wt" "$parent"
      exit 1
    fi
    if git -C "$wt" diff --quiet -- lock.txt; then
      cleanup_worktree "$wt" "$parent"
      die "Lock mutation for $phase produced no change."
    fi
    git -C "$wt" add -- lock.txt
    local commit_args=(-m "$subject")
    if [[ -n "$body" ]]; then
      commit_args+=(-m "$body")
    fi
    if ! git -C "$wt" commit "${commit_args[@]}" >/dev/null 2>&1; then
      cleanup_worktree "$wt" "$parent"
      die "Failed to commit lock change. Is git user.name/email configured? Run scripts/setup-git-identity.sh."
    fi
    local issue
    issue="$(row_field "$wt/lock.txt" "$phase" 2)"
    if [[ -n "$pre_push" && "${CONDUCTOR_NO_GH:-0}" != "1" ]]; then
      if ! ( "$pre_push" "$phase" "$issue" "$wt" ); then
        cleanup_worktree "$wt" "$parent"
        exit 1
      fi
    fi
    local push_out=""
    if push_out="$(git -C "$wt" push "$REMOTE" "HEAD:refs/heads/$MAIN_BRANCH" 2>&1)"; then
      LAST_ISSUE="$issue"
      cleanup_worktree "$wt" "$parent"
      sync_local_main || true
      return 0
    fi
    cleanup_worktree "$wt" "$parent"
    if [[ "$push_out" == *rejected* || "$push_out" == *"fetch first"* || "$push_out" == *"non-fast-forward"* || "$push_out" == *"failed to push"* ]]; then
      echo "lock.sh: push rejected for $phase (attempt $attempt/$MAX_ATTEMPTS); re-reading latest $MAIN_BRANCH..." >&2
      continue
    fi
    die "Failed to push lock change for $phase: $push_out"
  done
  die "Could not update lock.txt for $phase after $MAX_ATTEMPTS attempts because of concurrent updates. Re-run the command."
}

# --- mutators (run inside a subshell against the temporary worktree) ---

mutate_claim() {
  local file="$1" phase="$2" wt="$3"
  local status
  status="$(row_field "$file" "$phase" 3)"
  if [[ "$status" != "FREE" ]]; then
    local holder
    holder="$(row_field "$file" "$phase" 4)"
    die "Phase $phase is not claimable: status is $status${holder:+ (held by $holder)}."
  fi
  local dep dep_status
  for dep in $(phase_deps "$phase" "$wt/docs/phases"); do
    dep_status="$(row_field "$file" "$dep" 3)"
    if [[ "$dep_status" != "DONE" ]]; then
      die "Phase $phase depends on $dep, which is $dep_status (must be DONE)."
    fi
  done
  local claimed_at
  claimed_at="$(now_utc)"
  update_row "$file" "$phase" "IN_PROGRESS" "$CLAIM_MODEL" "$claimed_at" "$claimed_at" "$CLAIM_BRANCH"
}

mutate_heartbeat() {
  local file="$1" phase="$2"
  local status holder model claimed updated branch
  status="$(row_field "$file" "$phase" 3)"
  holder="$(row_field "$file" "$phase" 4)"
  [[ "$status" == "IN_PROGRESS" ]] || die "Phase $phase cannot heartbeat from status $status (must be IN_PROGRESS)."
  [[ "$holder" == "$CLAIM_MODEL" ]] || die "Phase $phase is claimed by $holder, not $CLAIM_MODEL."
  model="$holder"
  claimed="$(row_field "$file" "$phase" 5)"
  branch="$(row_field "$file" "$phase" 7)"
  updated="$(now_utc)"
  update_row "$file" "$phase" "IN_PROGRESS" "$model" "$claimed" "$updated" "$branch"
}

mutate_block() {
  local file="$1" phase="$2"
  local status holder model claimed branch
  status="$(row_field "$file" "$phase" 3)"
  holder="$(row_field "$file" "$phase" 4)"
  [[ "$status" == "IN_PROGRESS" ]] || die "Phase $phase cannot be blocked from status $status (must be IN_PROGRESS)."
  [[ "$holder" == "$CLAIM_MODEL" ]] || die "Phase $phase is claimed by $holder, not $CLAIM_MODEL."
  model="$holder"
  claimed="$(row_field "$file" "$phase" 5)"
  branch="$(row_field "$file" "$phase" 7)"
  update_row "$file" "$phase" "BLOCKED" "$model" "$claimed" "$(now_utc)" "$branch"
}

mutate_release() {
  local file="$1" phase="$2"
  local status holder updated
  status="$(row_field "$file" "$phase" 3)"
  holder="$(row_field "$file" "$phase" 4)"
  updated="$(row_field "$file" "$phase" 6)"
  case "$status" in
    IN_PROGRESS | BLOCKED) ;;
    *) die "Phase $phase cannot be released from status $status." ;;
  esac
  if [[ "$RELEASE_STALE" == "1" ]]; then
    [[ "$status" == "IN_PROGRESS" ]] || die "Stale takeover applies only to IN_PROGRESS phases (status is $status)."
    [[ "$holder" != "$CLAIM_MODEL" ]] || die "Phase $phase is already owned by you; run release $phase without --stale."
    local updated_epoch now_epoch age limit
    updated_epoch="$(node -e 'const t = Date.parse(process.argv[1]); if (Number.isNaN(t)) process.exit(1); process.stdout.write(String(Math.floor(t / 1000)));' "$updated")" || die "Phase $phase has invalid UPDATED_AT_UTC '$updated'."
    now_epoch="$(date -u +%s)"
    age=$(( now_epoch - updated_epoch ))
    limit=$(( STALE_HOURS * 3600 ))
    if (( age <= limit )); then
      die "Phase $phase is not stale yet (last update ${age}s ago; threshold is ${STALE_HOURS}h)."
    fi
  else
    [[ "$holder" == "$CLAIM_MODEL" ]] || die "Phase $phase is claimed by $holder, not $CLAIM_MODEL (only --stale can take over an inactive claim)."
  fi
  update_row "$file" "$phase" "FREE" "-" "-" "-" "-"
}

mutate_done() {
  local file="$1" phase="$2"
  local status holder model claimed branch
  status="$(row_field "$file" "$phase" 3)"
  holder="$(row_field "$file" "$phase" 4)"
  case "$status" in
    IN_PROGRESS | BLOCKED) ;;
    *) die "Phase $phase cannot be marked DONE from status $status." ;;
  esac
  [[ "$holder" == "$CLAIM_MODEL" ]] || die "Phase $phase is claimed by $holder, not $CLAIM_MODEL."
  model="$holder"
  claimed="$(row_field "$file" "$phase" 5)"
  branch="$(row_field "$file" "$phase" 7)"
  update_row "$file" "$phase" "DONE" "$model" "$claimed" "$(now_utc)" "$branch"
}

# --- GitHub helpers ---

cmd_sync_labels() {
  command -v gh >/dev/null 2>&1 || die "gh CLI not found; cannot sync labels."
  local line phase issue status holder model claimed updated branch num
  while IFS= read -r line; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    IFS='|' read -r phase issue status model claimed updated branch <<<"$line"
    phase="$(echo "$phase" | xargs)"
    issue="$(echo "$issue" | xargs)"
    status="$(echo "$status" | xargs)"
    [[ "$phase" =~ ^P[0-9]$ ]] || continue
    [[ "$issue" =~ ^#[0-9]+$ ]] || continue
    num="${issue#\#}"
    local target=""
    case "$status" in
      FREE) target="status:free" ;;
      IN_PROGRESS) target="status:in-progress" ;;
      BLOCKED) target="status:blocked" ;;
      DONE) target="status:done" ;;
      *) continue ;;
    esac
    local remove=()
    for label in status:free status:in-progress status:blocked status:done; do
      [[ "$label" == "$target" ]] || remove+=("$label")
    done
    local remove_csv
    remove_csv="$(IFS=,; echo "${remove[*]}")"
    echo "sync-labels: $phase -> $issue -> $target"
    gh issue edit "$num" --add-label "$target" --remove-label "$remove_csv" >/dev/null 2>&1 || echo "lock.sh: warning: could not update labels for $issue" >&2
  done < "$LOCK_FILE"
}

cmd_sync_issues() {
  local source="file" mapping_file="$ISSUES_FILE"
  while (( $# > 0 )); do
    case "$1" in
      --from-file)
        [[ $# -ge 2 ]] || die "--from-file requires a path."
        mapping_file="$2"
        source="file"
        shift 2
        ;;
      --from-gh)
        source="gh"
        shift
        ;;
      *)
        die "Unknown sync-issues option: $1"
        ;;
    esac
  done
  [[ -f "$LOCK_FILE" ]] || die "lock.txt not found at $LOCK_FILE"
  local temp
  temp="$(mktemp "${TMPDIR:-/tmp}/conductor-issues.XXXXXX")"
  if [[ "$source" == "gh" ]]; then
    command -v gh >/dev/null 2>&1 || die "gh CLI not found; cannot read issues from GitHub."
    command -v gh >/dev/null 2>&1
    local json
    json="$(mktemp "${TMPDIR:-/tmp}/conductor-gh.XXXXXX")"
    if ! gh issue list --label phase --state all --limit 200 --json number,title >"$json"; then
      rm -f "$json" "$temp"
      die "gh issue list failed."
    fi
    node - "$json" >"$temp" <<'NODE'
const fs = require('fs');
const issues = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const phase of ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']) {
  const prefix = `[${phase}] `;
  const matches = issues.filter((issue) => issue.title.startsWith(prefix));
  if (matches.length === 0) {
    console.error(`No GitHub issue found with title prefix '${prefix}'`);
    process.exit(1);
  }
  if (matches.length > 1) {
    console.error(`Multiple GitHub issues found with title prefix '${prefix}': ${matches.map((m) => `#${m.number}`).join(', ')}`);
    process.exit(1);
  }
  console.log(`${phase} #${matches[0].number}`);
}
NODE
    rm -f "$json"
  else
    [[ -f "$mapping_file" ]] || die "Issue mapping file not found: $mapping_file"
    cp "$mapping_file" "$temp"
  fi
  local line phase issue
  local updated=0
  while IFS= read -r line; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    line="${line//=/$' '}"
    phase="$(echo "$line" | awk '{print $1}')"
    issue="$(echo "$line" | awk '{print $2}')"
    [[ "$phase" =~ ^P[0-9]$ ]] || continue
    issue="$(normalize_issue "$issue")"
    update_issue "$LOCK_FILE" "$phase" "$issue"
    updated=$((updated + 1))
  done < "$temp"
  rm -f "$temp"
  (( updated > 0 )) || die "No phase issue mappings found."
  echo "lock.sh: synced $updated issue number(s) in lock.txt."
}

# --- commands ---

cmd_claim() {
  local phase="${1:-}"
  validate_phase "$phase"
  [[ -f "$LOCK_FILE" ]] || die "lock.txt not found at $LOCK_FILE"
  local branch_name
  branch_name="$(git -C "$ROOT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  [[ "$branch_name" == "$MAIN_BRANCH" ]] || die "Run 'claim' on '$MAIN_BRANCH' (current branch: ${branch_name:-unknown})."
  if ! git -C "$ROOT_DIR" diff --quiet || ! git -C "$ROOT_DIR" diff --cached --quiet; then
    die "Working tree has uncommitted tracked changes. Commit or stash them before claiming."
  fi
  CLAIM_MODEL="$(current_model)"
  local slug
  slug="$(meta_field "$phase" slug)"
  [[ -n "$slug" ]] || die "Phase $phase has no slug in its frontmatter."
  CLAIM_BRANCH="phase/${phase}-${slug}"
  run_lock_mutation "$phase" "chore(lock): claim $phase" "Agent: $CLAIM_MODEL\nBranch: $CLAIM_BRANCH" mutate_claim hook_claim
  local issue_num="${LAST_ISSUE#\#}"
  if [[ "$issue_num" =~ ^[0-9]+$ ]]; then
    gh_try issue edit "$issue_num" --add-assignee @me
    gh_try issue comment "$issue_num" --body "Claimed by $CLAIM_MODEL on branch $CLAIM_BRANCH."
  fi
  echo "Claimed $phase for $CLAIM_MODEL on branch $CLAIM_BRANCH."
  echo "Next: git checkout -b $CLAIM_BRANCH"
}

cmd_heartbeat() {
  local phase="${1:-}"
  validate_phase "$phase"
  CLAIM_MODEL="$(current_model)"
  run_lock_mutation "$phase" "chore(lock): heartbeat $phase" "" mutate_heartbeat
  echo "Heartbeat recorded for $phase by $CLAIM_MODEL."
}

cmd_block() {
  local phase="${1:-}" reason="${2:-}"
  validate_phase "$phase"
  [[ -n "${reason// /}" ]] || die "Usage: lock.sh block <PHASE> <reason> (a non-empty reason is required)."
  CLAIM_MODEL="$(current_model)"
  run_lock_mutation "$phase" "chore(lock): block $phase" "Reason: $reason" mutate_block hook_block
  local issue_num="${LAST_ISSUE#\#}"
  if [[ "$issue_num" =~ ^[0-9]+$ ]]; then
    gh_try issue comment "$issue_num" --body "Blocked by $CLAIM_MODEL: $reason"
  fi
  echo "Blocked $phase: $reason"
}

cmd_release() {
  local phase="${1:-}"
  shift || true
  validate_phase "$phase"
  RELEASE_STALE="0"
  while (( $# > 0 )); do
    case "$1" in
      --stale) RELEASE_STALE="1" ;;
      *) die "Unknown release option: $1" ;;
    esac
    shift
  done
  CLAIM_MODEL="$(current_model)"
  if [[ "$RELEASE_STALE" == "1" ]]; then
    run_lock_mutation "$phase" "chore(lock): release $phase (stale)" "Stale claim released by $CLAIM_MODEL." mutate_release hook_release
  else
    run_lock_mutation "$phase" "chore(lock): release $phase" "Released by $CLAIM_MODEL." mutate_release hook_release
  fi
  local issue_num="${LAST_ISSUE#\#}"
  if [[ "$issue_num" =~ ^[0-9]+$ ]]; then
    if [[ "$RELEASE_STALE" == "1" ]]; then
      gh_try issue comment "$issue_num" --body "Stale claim released by $CLAIM_MODEL; the phase is FREE again."
    else
      gh_try issue comment "$issue_num" --body "Released by $CLAIM_MODEL; the phase is FREE again."
    fi
  fi
  echo "Released $phase to FREE."
}

cmd_done() {
  local phase="${1:-}"
  validate_phase "$phase"
  CLAIM_MODEL="$(current_model)"
  run_lock_mutation "$phase" "chore(lock): done $phase" "Completed by $CLAIM_MODEL." mutate_done hook_done
  echo "Marked $phase DONE."
}

cmd_set_issue() {
  local phase="${1:-}" raw="${2:-}"
  validate_phase "$phase"
  [[ -n "$raw" ]] || die "Usage: lock.sh set-issue <PHASE> <ISSUE>"
  [[ -f "$LOCK_FILE" ]] || die "lock.txt not found at $LOCK_FILE"
  local issue
  issue="$(normalize_issue "$raw")"
  update_issue "$LOCK_FILE" "$phase" "$issue"
  echo "Set $phase issue to $issue in lock.txt."
}

cmd_verify() {
  [[ -f "$LOCK_FILE" ]] || die "lock.txt not found at $LOCK_FILE"
  command -v gh >/dev/null 2>&1 || die "gh CLI not found; verify needs GitHub issue access (set GH_TOKEN)."
  local issues_json
  issues_json="$(mktemp "${TMPDIR:-/tmp}/conductor-verify.XXXXXX")"
  if ! gh issue list --label phase --state all --limit 200 --json number,title,state,labels,body >"$issues_json"; then
    rm -f "$issues_json"
    die "gh issue list failed. Is GH_TOKEN set with issues:read access?"
  fi
  local status=0
  node - "$LOCK_FILE" "$issues_json" "$PHASES_DIR" <<'NODE' || status=$?
const fs = require('fs');
const path = require('path');
const [lockFile, issuesFile, phasesDir] = process.argv.slice(2);
const errors = [];

const lockText = fs.readFileSync(lockFile, 'utf8').replace(/\r\n/g, '\n');
const lines = lockText.split('\n');
if (!lockText.includes('Conductor phase lock')) errors.push('lock.txt is missing its header comment.');
if (!lockText.includes('# PHASE | ISSUE | STATUS | AGENT_MODEL | CLAIMED_AT_UTC | UPDATED_AT_UTC | BRANCH')) {
  errors.push('lock.txt is missing its column header comment.');
}
if (!lockText.endsWith('\n') || lockText.endsWith('\n\n')) {
  errors.push('lock.txt must end with exactly one newline (no trailing blank lines).');
}

const VALID_STATUSES = ['FREE', 'IN_PROGRESS', 'BLOCKED', 'DONE'];
const rows = [];
const seenPhases = new Set();
const seenIssues = new Map();
const isTimestamp = (value) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) && !Number.isNaN(Date.parse(value));

lines.forEach((line, index) => {
  if (!line.trim() || line.startsWith('#')) return;
  const fields = line.split('|').map((field) => field.trim());
  if (fields.length !== 7) {
    errors.push(`lock.txt line ${index + 1}: expected 7 fields, got ${fields.length}.`);
    return;
  }
  const [phase, issue, status, model, claimed, updated, branch] = fields;
  if (!/^P[0-9]$/.test(phase)) errors.push(`lock.txt line ${index + 1}: invalid phase '${phase}'.`);
  if (seenPhases.has(phase)) errors.push(`lock.txt has duplicate rows for ${phase}.`);
  seenPhases.add(phase);
  if (!VALID_STATUSES.includes(status)) errors.push(`${phase}: invalid status '${status}'.`);
  if (!/^#\d+$/.test(issue)) {
    errors.push(`${phase}: invalid issue '${issue}' (expected #number).`);
  } else if (seenIssues.has(issue)) {
    errors.push(`${phase}: issue ${issue} is also recorded for ${seenIssues.get(issue)}.`);
  } else {
    seenIssues.set(issue, phase);
  }
  if (status === 'FREE') {
    if (model !== '-' || claimed !== '-' || updated !== '-' || branch !== '-') {
      errors.push(`${phase}: FREE rows must have '-' in agent, claimed, updated and branch columns.`);
    }
  } else {
    if (!model || model === '-') errors.push(`${phase}: missing agent model for ${status}.`);
    if (!isTimestamp(claimed)) errors.push(`${phase}: invalid CLAIMED_AT_UTC '${claimed}'.`);
    if (!isTimestamp(updated)) errors.push(`${phase}: invalid UPDATED_AT_UTC '${updated}'.`);
    if (!branch || branch === '-') errors.push(`${phase}: missing branch for ${status}.`);
  }
  rows.push({ phase, issue, status, model, claimed, updated, branch });
});

for (const phase of ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']) {
  if (!seenPhases.has(phase)) errors.push(`lock.txt is missing a row for ${phase}.`);
}

const docs = {};
for (const row of rows) {
  let files = [];
  try {
    files = fs.readdirSync(phasesDir);
  } catch {
    errors.push(`Phase docs directory not found: ${phasesDir}`);
    break;
  }
  const file = files.find((name) => name.startsWith(`${row.phase}-`) && name.endsWith('.md'));
  if (!file) {
    errors.push(`Missing phase document for ${row.phase}.`);
    continue;
  }
  const text = fs.readFileSync(path.join(phasesDir, file), 'utf8').replace(/\r\n/g, '\n');
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) {
    errors.push(`Phase document ${file} has no frontmatter.`);
    continue;
  }
  const meta = {};
  for (const entry of fm[1].split('\n')) {
    const idx = entry.indexOf(':');
    if (idx > 0) meta[entry.slice(0, idx).trim()] = entry.slice(idx + 1).trim();
  }
  const deps = (meta.depends_on || '')
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((dep) => dep.trim())
    .filter(Boolean);
  docs[row.phase] = { title: meta.title, slug: meta.slug, deps };
}

for (const row of rows) {
  if (row.status === 'FREE') continue;
  const meta = docs[row.phase];
  if (!meta) continue;
  for (const dep of meta.deps) {
    const depRow = rows.find((candidate) => candidate.phase === dep);
    if (!depRow) errors.push(`${row.phase}: dependency ${dep} has no lock row.`);
    else if (depRow.status !== 'DONE') {
      errors.push(`${row.phase} is ${row.status} but dependency ${dep} is ${depRow.status} (must be DONE).`);
    }
  }
}

let issues = [];
try {
  issues = JSON.parse(fs.readFileSync(issuesFile, 'utf8'));
} catch (error) {
  console.error(`Lock verification failed: could not parse GitHub issue list JSON (${error.message}).`);
  process.exit(1);
}
if (!Array.isArray(issues)) {
  console.error('Lock verification failed: GitHub issue list is not an array.');
  process.exit(1);
}
const byNumber = new Map(issues.map((issue) => [Number(issue.number), issue]));
const lockNumbers = new Set(rows.map((row) => Number(row.issue.replace('#', ''))));
for (const issue of issues) {
  if (!lockNumbers.has(Number(issue.number))) {
    errors.push(`Issue #${issue.number} has the 'phase' label but is not recorded in lock.txt.`);
  }
}
const EXPECTED_STATUS_LABEL = {
  FREE: 'status:free',
  IN_PROGRESS: 'status:in-progress',
  BLOCKED: 'status:blocked',
  DONE: 'status:done',
};
for (const row of rows) {
  const num = Number(row.issue.replace('#', ''));
  const issue = byNumber.get(num);
  if (!issue) {
    errors.push(`${row.phase}: issue ${row.issue} was not found on GitHub.`);
    continue;
  }
  const labels = (issue.labels || []).map((label) => (typeof label === 'string' ? label : label.name));
  const meta = docs[row.phase];
  if (meta && meta.title) {
    const expectedTitle = `[${row.phase}] ${meta.title}`;
    if (issue.title !== expectedTitle) {
      errors.push(`${row.phase}: issue #${num} title is '${issue.title}', expected '${expectedTitle}'.`);
    }
  } else if (!String(issue.title).startsWith(`[${row.phase}] `)) {
    errors.push(`${row.phase}: issue #${num} title must start with '[${row.phase}] '.`);
  }
  if (!labels.includes('phase')) errors.push(`${row.phase}: issue #${num} is missing the 'phase' label.`);
  const statusLabels = labels.filter((label) => label.startsWith('status:'));
  const expectedLabel = EXPECTED_STATUS_LABEL[row.status];
  if (statusLabels.length !== 1 || statusLabels[0] !== expectedLabel) {
    errors.push(
      `${row.phase}: issue #${num} status labels [${statusLabels.join(', ')}] do not match lock status ${row.status} (expected '${expectedLabel}').`,
    );
  }
  const expectedState = row.status === 'DONE' ? 'CLOSED' : 'OPEN';
  if (issue.state !== expectedState) {
    errors.push(`${row.phase}: issue #${num} is ${issue.state}, expected ${expectedState} for ${row.status}.`);
  }
  const body = issue.body || '';
  if (!/^## Subphases$/m.test(body)) {
    errors.push(`${row.phase}: issue #${num} body is missing the '## Subphases' section.`);
  }
  if (row.status === 'DONE') {
    const unchecked = body.split('\n').filter((line) => /^\s*- \[ \]/.test(line));
    if (unchecked.length > 0) {
      errors.push(
        `${row.phase}: issue #${num} is DONE but has ${unchecked.length} unchecked checklist item(s), e.g. '${unchecked[0].trim()}'.`,
      );
    }
  }
}

if (errors.length > 0) {
  console.error(`Lock verification failed (${errors.length} issue${errors.length === 1 ? '' : 's'}):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(`Lock verification passed: ${rows.length} phases and ${issues.length} phase issues are in sync.`);
NODE
  rm -f "$issues_json"
  if (( status != 0 )); then
    exit "$status"
  fi
}

main() {
  local command="${1:-}"
  shift || true
  case "$command" in
    claim) cmd_claim "$@" ;;
    heartbeat) cmd_heartbeat "$@" ;;
    block) cmd_block "$@" ;;
    release) cmd_release "$@" ;;
    done) cmd_done "$@" ;;
    set-issue) cmd_set_issue "$@" ;;
    sync-issues) cmd_sync_issues "$@" ;;
    sync-labels) cmd_sync_labels "$@" ;;
    verify) cmd_verify "$@" ;;
    "" | -h | --help | help)
      usage
      ;;
    *)
      echo "lock.sh: unknown command '$command'" >&2
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
