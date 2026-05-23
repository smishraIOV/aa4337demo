#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

cd "$ROOT/client"
if [[ ! -d node_modules ]]; then
  npm install
fi
exec node send-rundler-demo-7702.mjs "$@"
