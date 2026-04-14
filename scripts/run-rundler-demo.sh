#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/client"
if [[ ! -d node_modules ]]; then
  npm install
fi
exec node send-rundler-demo.mjs "$@"
