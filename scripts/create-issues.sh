#!/usr/bin/env bash
# Create one GitHub issue per phase document in docs/phases/*.md.
#
# Idempotent: phases that already have an open or closed issue labelled
# `phase` with title "[Pn] <title>" are reused instead of created again.
# Records the phase -> issue mapping in .phase-issues (gitignored) and, when
# lock.txt exists, syncs the ISSUE column through scripts/lock.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PHASES_DIR="$ROOT_DIR/docs/phases"
LOCK_FILE="$ROOT_DIR/lock.txt"
MAPPING_FILE="$ROOT_DIR/.phase-issues"

die() {
  echo "create-issues.sh: $*" >&2
  exit 1
}

command -v gh >/dev/null 2>&1 || die "gh CLI not found. Install GitHub CLI and authenticate (GH_TOKEN)."
command -v node >/dev/null 2>&1 || die "node is required to parse phase frontmatter."
[[ -d "$PHASES_DIR" ]] || die "Phase docs directory not found: $PHASES_DIR"

work_dir="$(mktemp -d "${TMPDIR:-/tmp}/conductor-issues.XXXXXX")"
cleanup() {
  rm -rf "$work_dir" >/dev/null 2>&1 || true
}
trap cleanup EXIT

existing_json="$work_dir/existing.json"
if ! gh issue list --label phase --state all --limit 200 --json number,title >"$existing_json"; then
  die "gh issue list failed. Check GH_TOKEN and repository access."
fi

# Start the mapping from existing phase issues.
node - "$existing_json" >"$work_dir/mapping" <<'NODE'
const fs = require('fs');
const existing = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const phases = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'];
for (const phase of phases) {
  const prefix = `[${phase}] `;
  const matches = existing.filter((issue) => String(issue.title).startsWith(prefix));
  if (matches.length > 1) {
    console.error(`Multiple issues already exist with title prefix '${prefix}': ${matches.map((m) => `#${m.number}`).join(', ')}`);
    process.exit(1);
  }
  if (matches.length === 1) console.log(`${phase} #${matches[0].number}`);
}
NODE

# Build the manifest of phase docs (sorted by phase id).
node - "$PHASES_DIR" >"$work_dir/manifest.tsv" <<'NODE'
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const files = fs
  .readdirSync(dir)
  .filter((name) => /^P\d+-.*\.md$/.test(name))
  .sort();
for (const file of files) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) {
    console.error(`Missing frontmatter in ${file}`);
    process.exit(1);
  }
  const meta = {};
  for (const entry of fm[1].split('\n')) {
    const idx = entry.indexOf(':');
    if (idx > 0) meta[entry.slice(0, idx).trim()] = entry.slice(idx + 1).trim();
  }
  if (!/^P\d$/.test(meta.id || '')) {
    console.error(`Invalid or missing 'id' frontmatter in ${file}`);
    process.exit(1);
  }
  if (!meta.title) {
    console.error(`Missing 'title' frontmatter in ${file}`);
    process.exit(1);
  }
  if (!meta.slug) {
    console.error(`Missing 'slug' frontmatter in ${file}`);
    process.exit(1);
  }
  console.log([meta.id, meta.title, file].join('\t'));
}
NODE

created=0
existing_count=0

while IFS=$'\t' read -r phase title file; do
  [[ -n "${phase:-}" ]] || continue
  if grep -Fq "$phase #" "$work_dir/mapping"; then
    existing_count=$((existing_count + 1))
    continue
  fi
  body_file="$work_dir/${phase}.md"
  node - "$PHASES_DIR" "$phase" "$work_dir/mapping" "$body_file" <<'NODE'
const fs = require('fs');
const path = require('path');
const [phasesDir, phase, mappingFile, outFile] = process.argv.slice(2);
const manifest = fs
  .readdirSync(phasesDir)
  .filter((name) => name.startsWith(`${phase}-`) && name.endsWith('.md'));
if (manifest.length !== 1) {
  console.error(`Expected exactly one phase doc for ${phase}`);
  process.exit(1);
}
const fileName = manifest[0];
const text = fs.readFileSync(path.join(phasesDir, fileName), 'utf8').replace(/\r\n/g, '\n');
const fm = text.match(/^---\n([\s\S]*?)\n---/);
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

const mapping = new Map();
for (const rawLine of fs.readFileSync(mappingFile, 'utf8').split('\n')) {
  const line = rawLine.trim();
  if (!line) continue;
  const [depPhase, depIssue] = line.split(/\s+/);
  mapping.set(depPhase, depIssue);
}
const depLines = deps.length
  ? deps.map((dep) => {
      const issue = mapping.get(dep);
      if (!issue) {
        console.error(`Dependency ${dep} of ${phase} has no issue number yet.`);
        process.exit(1);
      }
      return `- Blocked by ${issue} (${dep})`;
    })
  : ['- None'];

const lines = text.split('\n');
let goal = '';
for (let i = 0; i < lines.length; i += 1) {
  if (/^## Goal\s*$/.test(lines[i])) {
    const paragraph = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      if (/^## /.test(lines[j])) break;
      if (lines[j].trim() === '') {
        if (paragraph.length > 0) break;
        continue;
      }
      paragraph.push(lines[j].trim());
    }
    goal = paragraph.join(' ');
    break;
  }
}
if (!goal) goal = meta.title;

const subphases = [];
for (const line of lines) {
  const match = line.match(/^### (P\d+\.\d+)\s+(.+?)\s*$/);
  if (match) subphases.push(`${match[1]} ${match[2]}`);
}

const body = [
  '## Goal',
  '',
  goal,
  '',
  '## Depends on',
  '',
  ...depLines,
  '',
  '## Subphases',
  '',
  ...subphases.map((item) => `- [ ] ${item}`),
  '',
  '## Details',
  '',
  `See docs/phases/${fileName} (full tasks, interfaces, tests, acceptance criteria and definition of done).`,
  '',
  '## Definition of done',
  '',
  '- [ ] All subphases checked, each with unit tests',
  '- [ ] lint, typecheck, tests, coverage gate and CI green',
  '- [ ] Architecture rules (layer boundaries) pass',
  '- [ ] Docs and ADRs updated',
  '- [ ] PR merged, lock.txt row set to DONE, issue closed',
  '',
].join('\n');
fs.writeFileSync(outFile, body, 'utf8');
NODE

  issue_title="[${phase}] ${title}"
  create_url="$(gh issue create --title "$issue_title" --body-file "$body_file" --label phase --label status:free 2>&1)" || {
    die "Failed to create issue for $phase: $create_url"
  }
  issue_num="$(printf '%s' "$create_url" | tr -d '\r' | sed -nE 's#.*/issues/([0-9]+).*#\1#p' | tail -n 1)"
  [[ "$issue_num" =~ ^[0-9]+$ ]] || die "Could not parse issue number for $phase from gh output: $create_url"
  printf '%s #%s\n' "$phase" "$issue_num" >>"$work_dir/mapping"
  echo "created $phase #$issue_num: $issue_title"
  created=$((created + 1))
done <"$work_dir/manifest.tsv"

# Sort mapping by phase id and persist.
node - "$work_dir/mapping" "$MAPPING_FILE" <<'NODE'
const fs = require('fs');
const [input, output] = process.argv.slice(2);
const rows = fs
  .readFileSync(input, 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => line.split(/\s+/));
rows.sort((a, b) => a[0].localeCompare(b[0]));
fs.writeFileSync(output, `${rows.map((row) => row.join(' ')).join('\n')}\n`, 'utf8');
NODE

phase_count="$(node - "$work_dir/manifest.tsv" <<'NODE'
const fs = require('fs');
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter((line) => line.trim());
process.stdout.write(String(lines.length));
NODE
)"
mapping_count="$(wc -l < "$MAPPING_FILE" | tr -d ' ')"

echo "Phase docs: $phase_count; created: $created; existing: $existing_count; mapped: $mapping_count"

if [[ -f "$LOCK_FILE" ]]; then
  bash "$SCRIPT_DIR/lock.sh" sync-issues --from-file "$MAPPING_FILE"
fi

if [[ "$mapping_count" -lt "$phase_count" ]]; then
  die "Only $mapping_count of $phase_count phases have an issue mapping. Check dependency ordering."
fi
