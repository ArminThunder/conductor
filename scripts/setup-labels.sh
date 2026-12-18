#!/usr/bin/env bash
# Creates or updates the GitHub labels Conductor's phase workflow depends on.
# Requires an authenticated gh CLI. Safe to run repeatedly.
set -euo pipefail

ensure_label() {
  local name="$1" color="$2" description="$3"
  if gh label list --limit 100 --json name --jq '.[].name' | grep -Fxq "$name"; then
    gh label edit "$name" --color "$color" --description "$description" >/dev/null
  else
    gh label create "$name" --color "$color" --description "$description" >/dev/null
  fi
  echo "label ok: $name"
}

ensure_label "phase" "#7C5CFF" "A planned Conductor delivery phase (P0-P9)"
ensure_label "status:free" "#22D3EE" "Phase is unclaimed and dependency-ready"
ensure_label "status:in-progress" "#FFC857" "Phase is claimed and being implemented"
ensure_label "status:blocked" "#FB7185" "Phase is blocked; see the latest issue comment"
ensure_label "status:done" "#34D399" "Phase is merged, verified and closed"
ensure_label "needs-human" "#FBBF24" "A human decision or review is required"
