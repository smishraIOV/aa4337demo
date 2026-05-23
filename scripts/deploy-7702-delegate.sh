#!/usr/bin/env bash
# Deploy Simple7702Account delegate on Anvil; updates cache/anvil-demo-addresses.json.
# Skips when SIMPLE7702_DELEGATE or the json field already has bytecode on RPC_URL.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

RPC_URL="${RPC_URL:-${NODE_HTTP:-http://127.0.0.1:8545}}"
JSON_PATH="$ROOT/cache/anvil-demo-addresses.json"
DEPLOYER_KEY="${DEPLOYER_PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}"

has_contract_code() {
  local addr="$1"
  local code
  code="$(cast code "$addr" --rpc-url "$RPC_URL" 2>/dev/null || true)"
  [[ -n "$code" && "$code" != "0x" ]]
}

if ! command -v cast >/dev/null 2>&1; then
  echo "cast not found on PATH (install Foundry)." >&2
  exit 1
fi

if ! cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1; then
  echo "Cannot reach RPC at ${RPC_URL} (start Anvil first?)." >&2
  exit 1
fi

candidate="${SIMPLE7702_DELEGATE:-}"
if [[ -z "$candidate" && -f "$JSON_PATH" ]]; then
  candidate="$(node -p "try{JSON.parse(require('fs').readFileSync('$JSON_PATH','utf8')).simple7702Delegate||''}catch(e){''}")"
fi

if [[ -n "$candidate" ]] && has_contract_code "$candidate"; then
  echo "Simple7702Account delegate already at ${candidate}"
  exit 0
fi

echo "Deploying Simple7702Account delegate to ${RPC_URL}..."
forge script script/Deploy7702Delegate.s.sol:Deploy7702Delegate \
  --rpc-url "$RPC_URL" \
  --broadcast \
  --private-key "$DEPLOYER_KEY"
