#!/usr/bin/env bash
# Regression tests for the repository shell scripts.
# Runs against a throw-away bare remote and a fake gh backed by FAKE_GH_STATE.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(cd "$SCRIPT_DIR/../.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/conductor-script-tests.XXXXXX")"
FAKE_BIN="$WORK/fake-bin"
export FAKE_GH_STATE="$WORK/gh-state.json"
export PATH="$FAKE_BIN:$PATH"

cleanup() {
  cd / 2>/dev/null || true
  rm -rf "$WORK" >/dev/null 2>&1 || true
}
trap cleanup EXIT

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); echo "PASS: $1"; }
bad() { FAIL=$((FAIL + 1)); echo "FAIL: $1"; }
expect_ok() { local desc="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$desc"; else bad "$desc (expected success)"; fi; }
expect_fail() { local desc="$1"; shift; if "$@" >/dev/null 2>&1; then bad "$desc (expected failure)"; else ok "$desc"; fi; }
node_ok() {
  local desc="$1"
  shift
  if "$@" >/dev/null 2>&1; then ok "$desc"; else bad "$desc"; fi
}

syntax_ok=1
for script in "$SRC/scripts/"*.sh "$SCRIPT_DIR/run.sh"; do
  if ! bash -n "$script"; then
    echo "bash -n failed: $script" >&2
    syntax_ok=0
  fi
done
if [[ "$syntax_ok" == "1" ]]; then ok "scripts pass bash -n syntax check"; else bad "scripts fail bash -n syntax check"; fi

mkdir -p "$FAKE_BIN" "$WORK/seed/scripts" "$WORK/seed/docs/phases"
cp "$SCRIPT_DIR/fake-bin/gh" "$FAKE_BIN/gh"
cp "$SCRIPT_DIR/fake-bin/gh-fake.mjs" "$FAKE_BIN/gh-fake.mjs"
chmod +x "$FAKE_BIN/gh"
cp "$SRC/scripts/"*.sh "$WORK/seed/scripts/"
chmod +x "$WORK/seed/scripts/"*.sh
cp "$SRC/docs/phases/"*.md "$WORK/seed/docs/phases/"

printf '{"issues":[],"nextNumber":1}\n' >"$FAKE_GH_STATE"

cat >"$WORK/seed/lock.txt" <<'LOCK'
# Conductor phase lock. Edit ONLY through scripts/lock.sh. Do not hand-edit.
# STATUS: FREE | IN_PROGRESS | BLOCKED | DONE
# PHASE | ISSUE | STATUS | AGENT_MODEL | CLAIMED_AT_UTC | UPDATED_AT_UTC | BRANCH
P0 | #0 | FREE | - | - | - | -
P1 | #0 | FREE | - | - | - | -
P2 | #0 | FREE | - | - | - | -
P3 | #0 | FREE | - | - | - | -
P4 | #0 | FREE | - | - | - | -
P5 | #0 | FREE | - | - | - | -
P6 | #0 | FREE | - | - | - | -
P7 | #0 | FREE | - | - | - | -
P8 | #0 | FREE | - | - | - | -
P9 | #0 | FREE | - | - | - | -


LOCK

cat >"$WORK/seed/.gitignore" <<'IGN'
.agent-model
.phase-issues
tmp/
IGN

# --- bare remote and seed repo ---
git init -q --bare -b main "$WORK/remote.git"
cp -r "$WORK/seed" "$WORK/seed-clone"
cd "$WORK/seed-clone"
git init -q -b main
git remote add origin "$WORK/remote.git"
bash scripts/setup-git-identity.sh "Agent Setup" >/dev/null 2>&1
name="$(git config --local user.name)"
email="$(git config --local user.email)"
[[ "$name" == "Agent Setup" && "$email" == "agent-setup@agents.conductor.local" ]] && ok "setup-git-identity sets local name/email" || bad "setup-git-identity identity: $name <$email>"
git add -A
git commit -q -m "chore: seed scripts test repo"
git push -q -u origin main 2>/dev/null

# --- basic claim gating ---
expect_fail "claim P1 refused while dependency P0 is FREE" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Alpha" bash scripts/lock.sh claim P1
expect_ok "claim P0 succeeds for a FREE phase with no deps" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Alpha" bash scripts/lock.sh claim P0
row="$(git show origin/main:lock.txt | grep '^P0 ')"
[[ "$row" == "P0 | #0 | IN_PROGRESS | Agent Alpha | "*" | phase/P0-bootstrap" ]] && ok "remote lock row reflects P0 claim/branch" || bad "remote P0 row: $row"
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] && ok "local main fast-forwarded after claim" || bad "local main not synced after claim"
git show origin/main:lock.txt >"$WORK/lock-after-claim.txt"
node_ok "claim normalizes lock.txt trailing blank lines" node - "$WORK/lock-after-claim.txt" <<'NODE'
const fs = require('fs');
const text = fs.readFileSync(process.argv[2], 'utf8');
if (!text.endsWith('\n') || text.endsWith('\n\n')) process.exit(1);
NODE
expect_fail "claim P0 again refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Alpha" bash scripts/lock.sh claim P0

# --- ownership & lifecycle on P0 ---
expect_fail "heartbeat by non-owner refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Beta" bash scripts/lock.sh heartbeat P0
sleep 1 # timestamps have one-second resolution; ensure a heartbeat changes the row
expect_ok "heartbeat by owner succeeds" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Alpha" bash scripts/lock.sh heartbeat P0
expect_fail "done by non-owner refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Beta" bash scripts/lock.sh done P0
expect_fail "block without reason refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Alpha" bash scripts/lock.sh block P0
expect_ok "done by owner succeeds" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Alpha" bash scripts/lock.sh done P0
[[ "$(git show origin/main:lock.txt | grep '^P0 ')" == *"DONE"* ]] && ok "P0 DONE on remote" || bad "P0 not DONE"
expect_fail "heartbeat after done refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Alpha" bash scripts/lock.sh heartbeat P0

# --- concurrent claim of P1 ---
git clone -q "$WORK/remote.git" "$WORK/clone-a"
git clone -q "$WORK/remote.git" "$WORK/clone-b"
for c in clone-a clone-b; do
  (cd "$WORK/$c" && git config user.name "Agent" && git config user.email "agent@agents.conductor.local")
done
(cd "$WORK/clone-a" && CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent One" bash scripts/lock.sh claim P1 >"$WORK/a.out" 2>&1) & pid_a=$!
(cd "$WORK/clone-b" && CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Two" bash scripts/lock.sh claim P1 >"$WORK/b.out" 2>&1) & pid_b=$!
rc_a=0
wait $pid_a || rc_a=$?
rc_b=0
wait $pid_b || rc_b=$?
if [[ "$rc_a" -eq 0 && "$rc_b" -ne 0 ]] || [[ "$rc_a" -ne 0 && "$rc_b" -eq 0 ]]; then
  ok "concurrent claim produces exactly one winner"
else
  bad "concurrent claim results: rc_a=$rc_a rc_b=$rc_b; a=$(cat "$WORK/a.out") b=$(cat "$WORK/b.out")"
fi
git -C "$WORK/clone-a" fetch -q origin main
row="$(git -C "$WORK/clone-a" show origin/main:lock.txt | grep '^P1 ')"
if [[ "$row" == *"IN_PROGRESS | Agent One"* || "$row" == *"IN_PROGRESS | Agent Two"* ]]; then ok "concurrent winner recorded on remote: $row"; else bad "concurrent winner row: $row"; fi
winner="$(echo "$row" | awk -F' \\| ' '{print $4}')"
# remote history must stay linear
if git -C "$WORK/clone-a" rev-list --merges origin/main | grep -q .; then bad "remote main contains merge commits from lock pushes"; else ok "no merges introduced by lock pushes"; fi

# --- block/release/ownership ---
cd "$WORK/clone-a"
git fetch -q origin main && git merge -q --ff-only origin/main
expect_fail "block by non-owner refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Someone Else" bash scripts/lock.sh block P1 "nope"
expect_ok "block by owner sets BLOCKED" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="$winner" bash scripts/lock.sh block P1 "waiting on spec"
git fetch -q origin main && git merge -q --ff-only origin/main
[[ "$(git show origin/main:lock.txt | grep '^P1 ')" == *"BLOCKED | $winner"* ]] && ok "P1 BLOCKED on remote" || bad "P1 not BLOCKED"
expect_fail "heartbeat while BLOCKED refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="$winner" bash scripts/lock.sh heartbeat P1
expect_ok "owner release from BLOCKED succeeds" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="$winner" bash scripts/lock.sh release P1
git fetch -q origin main && git merge -q --ff-only origin/main
row="$(git show origin/main:lock.txt | grep '^P1 ')"
[[ "$row" == "P1 | #0 | FREE | - | - | - | -" ]] && ok "released row reset to FREE placeholders" || bad "released row: $row"

# --- dependencies & stale takeover ---
expect_fail "claim P2 refused while P1 is FREE" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Three" bash scripts/lock.sh claim P2
expect_ok "claim P1 by Agent Beta succeeds" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Beta" bash scripts/lock.sh claim P1
expect_fail "release by non-owner without --stale refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Gamma" bash scripts/lock.sh release P1
expect_fail "release --stale refused for fresh claim" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Gamma" bash scripts/lock.sh release P1 --stale
expect_fail "release --stale by owner refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Beta" bash scripts/lock.sh release P1 --stale
# Backdate the claim on the remote with a direct commit.
git clone -q "$WORK/remote.git" "$WORK/backdate"
cd "$WORK/backdate"
git config user.name "Sim"
git config user.email "sim@example.test"
node - "$WORK/backdate/lock.txt" <<'NODE'
const fs = require('fs');
const file = process.argv[2];
const lines = fs
  .readFileSync(file, 'utf8')
  .split('\n')
  .map((line) => {
    if (!line.startsWith('P1 | ')) return line;
    const f = line.split('|').map((x) => x.trim());
    f[5] = '2026-01-01T00:00:00Z';
    return f.join(' | ');
  });
fs.writeFileSync(file, lines.join('\n'));
NODE
git add lock.txt && git commit -q -m "test: backdate P1 heartbeat" && git push -q origin main 2>/dev/null
cd "$WORK/clone-a"
expect_ok "release --stale succeeds after 6h threshold" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Gamma" bash scripts/lock.sh release P1 --stale
git fetch -q origin main && git merge -q --ff-only origin/main
[[ "$(git show origin/main:lock.txt | grep '^P1 ')" == "P1 | #0 | FREE | - | - | - | -" ]] && ok "stale takeover resets P1 to FREE" || bad "stale P1 row not FREE"
expect_fail "claim P2 still refused while P1 FREE" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Three" bash scripts/lock.sh claim P2
expect_ok "claim P1 again by Agent Beta" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Beta" bash scripts/lock.sh claim P1
expect_fail "done P1 wrong owner refused" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Gamma" bash scripts/lock.sh done P1
expect_ok "done P1 by owner succeeds" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Beta" bash scripts/lock.sh done P1
expect_ok "claim P2 succeeds after P1 DONE" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Three" bash scripts/lock.sh claim P2
expect_fail "claim P4 refused while deps P1 done but P2 in progress" env CONDUCTOR_NO_GH=1 CONDUCTOR_AGENT_MODEL="Agent Four" bash scripts/lock.sh claim P4

# --- create-issues idempotency and lock sync ---
cd "$WORK/clone-a"
git fetch -q origin main && git merge -q --ff-only origin/main
printf '\n\n\n' >>lock.txt
expect_ok "create-issues first run creates 10 issues" env -u CONDUCTOR_NO_GH bash scripts/create-issues.sh
count1="$(node -e 'const s=require(process.argv[1]); console.log(s.issues.length)' "$FAKE_GH_STATE")"
[[ "$count1" == "10" ]] && ok "fake GitHub has 10 phase issues" || bad "issue count after create: $count1"
map1="$(cat .phase-issues)"
expect_ok "create-issues second run is idempotent" env -u CONDUCTOR_NO_GH bash scripts/create-issues.sh
count2="$(node -e 'const s=require(process.argv[1]); console.log(s.issues.length)' "$FAKE_GH_STATE")"
[[ "$count2" == "10" && "$map1" == "$(cat .phase-issues)" ]] && ok "second create-issues run created no duplicates" || bad "idempotency failed: count=$count2"
grep -q '^P0 #1$' .phase-issues && ok ".phase-issues maps P0 #1" || bad ".phase-issues: $(head -3 .phase-issues)"
grep -q '^P2 | #3 |' lock.txt && ok "lock.txt issue columns synced" || bad "lock.txt not synced: $(grep '^P2 ' lock.txt)"
node_ok "sync-issues normalizes lock.txt trailing blank lines" node - "$WORK/clone-a/lock.txt" <<'NODE'
const fs = require('fs');
const text = fs.readFileSync(process.argv[2], 'utf8');
if (!text.endsWith('\n') || text.endsWith('\n\n')) process.exit(1);
NODE
# issue body dependency links and subphase extraction
node - "$FAKE_GH_STATE" <<'NODE' && ok "issue bodies have goal, dependency links and subphases" || exit 1
const s = require(process.argv[2]);
const byTitle = (prefix) => s.issues.find((i) => i.title.startsWith(prefix));
const p2 = byTitle('[P2] ');
const p0 = byTitle('[P0] ');
const fail = (m) => {
  console.error(m);
  process.exit(1);
};
if (!p0.labels.includes('phase') || !p0.labels.includes('status:free')) fail('labels missing on P0 issue');
if (!p2.body.includes('- Blocked by #2 (P1)')) fail('P2 missing dependency link: ' + p2.body);
if (!p0.body.includes('- None')) fail('P0 should have - None dependencies');
if (!p2.body.includes('- [ ] P2.1 ')) fail('P2 subphase checkbox missing');
if (!p2.body.includes('docs/phases/P2-cloud-api.md')) fail('P2 details link missing');
if (!p2.body.includes('## Definition of done')) fail('DoD section missing');
NODE

# --- verify checks (fake gh) ---
# Align fake GitHub state with lock: P0, P1 DONE/closed/status:done/ticked; P2 IN_PROGRESS; rest FREE.
node - "$FAKE_GH_STATE" "$WORK/clone-a/lock.txt" <<'NODE'
const fs = require('fs');
const [stateFile, lockFile] = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const lines = fs.readFileSync(lockFile, 'utf8').split('\n').filter((l) => /^P\d \|/.test(l));
const statusLabel = { FREE: 'status:free', IN_PROGRESS: 'status:in-progress', BLOCKED: 'status:blocked', DONE: 'status:done' };
for (const line of lines) {
  const f = line.split('|').map((x) => x.trim());
  const status = f[2];
  const issueNum = Number(f[1].replace('#', ''));
  const issue = state.issues.find((i) => i.number === issueNum);
  if (!issue) continue;
  issue.labels = ['phase', statusLabel[status]];
  issue.state = status === 'DONE' ? 'CLOSED' : 'OPEN';
  if (status === 'DONE') issue.body = issue.body.replace(/- \[ \]/g, '- [x]');
}
fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
NODE
expect_ok "verify passes when lock and GitHub agree" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify

# failure: wrong title
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title.startsWith('[P3] '));
i._title = i.title;
i.title = 'Wrong title';
fs.writeFileSync(f, JSON.stringify(s));
NODE
expect_fail "verify fails on wrong title" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title === 'Wrong title');
i.title = i._title;
delete i._title;
fs.writeFileSync(f, JSON.stringify(s));
NODE

# failure: wrong status label
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title.startsWith('[P4] '));
i.labels = ['phase', 'status:in-progress'];
fs.writeFileSync(f, JSON.stringify(s));
NODE
expect_fail "verify fails on wrong status label" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title.startsWith('[P4] '));
i.labels = ['phase', 'status:free'];
fs.writeFileSync(f, JSON.stringify(s));
NODE

# failure: done issue left open
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title.startsWith('[P0] '));
i.state = 'OPEN';
fs.writeFileSync(f, JSON.stringify(s));
NODE
expect_fail "verify fails on DONE issue still open" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title.startsWith('[P0] '));
i.state = 'CLOSED';
fs.writeFileSync(f, JSON.stringify(s));
NODE

# failure: unchecked checkbox on DONE issue
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title.startsWith('[P1] '));
i._body = i.body;
i.body = i.body.replace('- [x] P1.1', '- [ ] P1.1');
fs.writeFileSync(f, JSON.stringify(s));
NODE
expect_fail "verify fails on unchecked DONE checklist item" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
const i = s.issues.find((x) => x.title.startsWith('[P1] '));
i.body = i._body;
delete i._body;
fs.writeFileSync(f, JSON.stringify(s));
NODE

# failure: issue number mismatch / extra phase issue
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
s.issues.push({ number: 99, title: '[P9] Extra', body: '## Subphases\n- [ ] x', state: 'OPEN', labels: ['phase', 'status:free'], assignees: [] });
fs.writeFileSync(f, JSON.stringify(s));
NODE
expect_fail "verify fails on extra phase-labelled issue" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify
node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f));
s.issues = s.issues.filter((i) => i.number !== 99);
fs.writeFileSync(f, JSON.stringify(s));
NODE
expect_ok "verify passes again after fixing fake state" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify

# failure: dependency not DONE for non-FREE row
node - "$WORK/clone-a/lock.txt" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const t = fs
  .readFileSync(f, 'utf8')
  .replace(/^P3 \| #4 \| FREE.*$/m, 'P3 | #4 | IN_PROGRESS | Agent X | 2026-12-18T10:00:00Z | 2026-12-18T10:00:00Z | phase/P3-ai-engine');
fs.writeFileSync(f, t);
NODE
expect_fail "verify fails when dependency not DONE for active row" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify
node - "$WORK/clone-a/lock.txt" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const t = fs.readFileSync(f, 'utf8').replace(/^P3 \| #4 \| IN_PROGRESS.*$/m, 'P3 | #4 | FREE | - | - | - | -');
fs.writeFileSync(f, t);
NODE
expect_ok "verify passes after restoring row" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify

# --- sync-labels best effort ---
expect_ok "sync-labels runs with fake gh" env -u CONDUCTOR_NO_GH bash scripts/lock.sh sync-labels

# --- pre-push GitHub sync and completion gating ---
git add lock.txt
git commit -q -m "chore: sync issue numbers in test lock"
git push -q origin main 2>/dev/null

fake_issue_labels() {
  node - "$FAKE_GH_STATE" "$1" <<'NODE'
const fs = require('fs');
const state = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const issue = state.issues.find((item) => item.title.startsWith(process.argv[3]));
if (!issue) process.exit(1);
process.stdout.write(issue.labels.join(','));
NODE
}

expect_ok "block P2 with gh sync succeeds" env -u CONDUCTOR_NO_GH CONDUCTOR_AGENT_MODEL="Agent Three" bash scripts/lock.sh block P2 "hook test"
git fetch -q origin main && git merge -q --ff-only origin/main
[[ "$(git show origin/main:lock.txt | grep '^P2 ')" == *"BLOCKED | Agent Three"* ]] && ok "block updates remote lock row" || bad "block remote row wrong"
labels="$(fake_issue_labels '[P2] ')"
[[ "$labels" == *"status:blocked"* && "$labels" != *"status:in-progress"* ]] && ok "block pre-push syncs status:blocked label" || bad "block labels: $labels"

expect_ok "release P2 with gh sync succeeds" env -u CONDUCTOR_NO_GH CONDUCTOR_AGENT_MODEL="Agent Three" bash scripts/lock.sh release P2
git fetch -q origin main && git merge -q --ff-only origin/main
[[ "$(git show origin/main:lock.txt | grep '^P2 ')" == "P2 | #3 | FREE | - | - | - | -" ]] && ok "release resets remote lock row" || bad "release remote row wrong"
labels="$(fake_issue_labels '[P2] ')"
[[ "$labels" == *"status:free"* && "$labels" != *"status:blocked"* ]] && ok "release pre-push syncs status:free label" || bad "release labels: $labels"

before="$(git rev-parse origin/main)"
expect_fail "claim aborts before push when label sync fails" env -u CONDUCTOR_NO_GH FAKE_GH_FAIL="issue edit" CONDUCTOR_AGENT_MODEL="Agent Hook" bash scripts/lock.sh claim P2
git fetch -q origin main
[[ "$(git rev-parse origin/main)" == "$before" ]] && ok "failed label sync pushes no claim commit" || bad "failed label sync still pushed"
[[ "$(git show origin/main:lock.txt | grep '^P2 ')" == "P2 | #3 | FREE | - | - | - | -" ]] && ok "failed claim leaves remote row FREE" || bad "failed claim altered remote row"
labels="$(fake_issue_labels '[P2] ')"
[[ "$labels" == *"status:free"* ]] && ok "failed claim leaves issue label free" || bad "failed claim changed labels: $labels"

expect_ok "claim P2 with gh sync succeeds" env -u CONDUCTOR_NO_GH CONDUCTOR_AGENT_MODEL="Agent Hook" bash scripts/lock.sh claim P2
git fetch -q origin main && git merge -q --ff-only origin/main
[[ "$(git show origin/main:lock.txt | grep '^P2 ')" == "P2 | #3 | IN_PROGRESS | Agent Hook | "*" | phase/P2-cloud-api" ]] && ok "claim updates remote lock row with synced issue" || bad "claim remote row wrong: $(git show origin/main:lock.txt | grep '^P2 ')"
labels="$(fake_issue_labels '[P2] ')"
[[ "$labels" == *"status:in-progress"* && "$labels" != *"status:free"* ]] && ok "claim pre-push syncs status:in-progress label" || bad "claim labels: $labels"
node_ok "claim assigns and comments best-effort" node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const state = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const issue = state.issues.find((item) => item.title.startsWith('[P2] '));
if (!issue.assignees.includes('me')) process.exit(1);
if (!(issue.comments || []).some((comment) => comment.includes('Claimed by Agent Hook'))) process.exit(1);
NODE

# done refuses while issue open/unchecked, open/ticked, closed/unchecked.
before="$(git rev-parse origin/main)"
expect_fail "done refuses OPEN issue with unchecked boxes" env -u CONDUCTOR_NO_GH CONDUCTOR_AGENT_MODEL="Agent Hook" bash scripts/lock.sh done P2
git fetch -q origin main
[[ "$(git rev-parse origin/main)" == "$before" ]] && ok "failed done pushes no DONE commit" || bad "failed done pushed a commit"

node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f, 'utf8'));
const i = s.issues.find((x) => x.title.startsWith('[P2] '));
i.body = i.body.replace(/- \[ \]/g, '- [x]');
fs.writeFileSync(f, JSON.stringify(s, null, 2));
NODE
expect_fail "done refuses OPEN issue even with all boxes ticked" env -u CONDUCTOR_NO_GH CONDUCTOR_AGENT_MODEL="Agent Hook" bash scripts/lock.sh done P2
git fetch -q origin main
[[ "$(git rev-parse origin/main)" == "$before" ]] && ok "OPEN ticked issue still pushes no DONE commit" || bad "OPEN ticked issue pushed"

node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f, 'utf8'));
const i = s.issues.find((x) => x.title.startsWith('[P2] '));
i.state = 'CLOSED';
i.body = i.body.replace('- [x]', '- [ ]');
fs.writeFileSync(f, JSON.stringify(s, null, 2));
NODE
expect_fail "done refuses CLOSED issue with unchecked box" env -u CONDUCTOR_NO_GH CONDUCTOR_AGENT_MODEL="Agent Hook" bash scripts/lock.sh done P2
git fetch -q origin main
[[ "$(git rev-parse origin/main)" == "$before" ]] && ok "CLOSED unchecked issue pushes no DONE commit" || bad "CLOSED unchecked issue pushed"
labels="$(fake_issue_labels '[P2] ')"
[[ "$labels" == *"status:in-progress"* && "$labels" != *"status:done"* ]] && ok "refused done leaves status:in-progress label" || bad "refused done labels: $labels"

node - "$FAKE_GH_STATE" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
const s = JSON.parse(fs.readFileSync(f, 'utf8'));
const i = s.issues.find((x) => x.title.startsWith('[P2] '));
i.body = i.body.replace('- [ ]', '- [x]');
fs.writeFileSync(f, JSON.stringify(s, null, 2));
NODE
before="$(git rev-parse origin/main)"
expect_ok "done succeeds when issue is CLOSED and fully ticked" env -u CONDUCTOR_NO_GH CONDUCTOR_AGENT_MODEL="Agent Hook" bash scripts/lock.sh done P2
git fetch -q origin main && git merge -q --ff-only origin/main
[[ "$(git rev-parse origin/main)" != "$before" ]] && ok "done pushes the DONE lock commit" || bad "done did not push"
[[ "$(git show origin/main:lock.txt | grep '^P2 ')" == "P2 | #3 | DONE | Agent Hook | "*" | phase/P2-cloud-api" ]] && ok "done updates remote row to DONE" || bad "done remote row wrong: $(git show origin/main:lock.txt | grep '^P2 ')"
labels="$(fake_issue_labels '[P2] ')"
[[ "$labels" == *"status:done"* && "$labels" != *"status:in-progress"* && "$labels" != *"status:free"* ]] && ok "done pre-push syncs status:done label" || bad "done labels: $labels"
expect_ok "verify passes after GitHub-synced completion" env -u CONDUCTOR_NO_GH bash scripts/lock.sh verify

echo "----------------------------------------"
echo "PASS=$PASS FAIL=$FAIL WORK=$WORK"
if [[ "$FAIL" -ne 0 ]]; then
  exit 1
fi
