#!/usr/bin/env bash
# Configure the repo-local git identity for an AI agent model.
#
# Usage:
#   scripts/setup-git-identity.sh ["Exact Model Name"]
#
# The model name is stored in .agent-model (gitignored, first line). When an
# argument is given it is written/overwritten; otherwise the existing file is
# read. Git identity is set only for this repository:
#   user.name  = "<model name>"
#   user.email = "<model-slug>@agents.conductor.local"
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MODEL_FILE="$ROOT_DIR/.agent-model"

die() {
  echo "setup-git-identity.sh: $*" >&2
  exit 1
}

if (( $# > 1 )); then
  die "Usage: scripts/setup-git-identity.sh [\"Exact Model Name\"]"
fi

if (( $# == 1 )); then
  model="$(printf '%s' "$1" | tr -d '\r' | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  [[ -n "$model" ]] || die "Model name must not be empty."
  printf '%s\n' "$model" > "$MODEL_FILE"
elif [[ -f "$MODEL_FILE" ]]; then
  model="$(tr -d '\r' < "$MODEL_FILE" | head -n 1 | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  [[ -n "$model" ]] || die ".agent-model exists but its first line is empty. Pass your exact model name as the first argument."
else
  die ".agent-model is missing. Pass your exact model name: scripts/setup-git-identity.sh \"Exact Model Name\""
fi

slug="$(printf '%s' "$model" | tr '[:upper:]' '[:lower:]' | sed -E 's/[[:space:]]+/-/g; s/[^a-z0-9._-]//g')"
[[ -n "$slug" ]] || die "Could not derive an email slug from model name '$model'."
email="${slug}@agents.conductor.local"

git -C "$ROOT_DIR" config --local user.name "$model"
git -C "$ROOT_DIR" config --local user.email "$email"

configured_name="$(git -C "$ROOT_DIR" config --local --get user.name)"
configured_email="$(git -C "$ROOT_DIR" config --local --get user.email)"

echo "model: $configured_name"
echo "email: $configured_email"
echo "Stored model name in .agent-model (gitignored)."
