#!/usr/bin/env bash
# Deploy mock token/swap/paymaster (+ 7702 delegate) and write cache/demo-addresses.json.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

RPC_URL="${RPC_URL:-${NODE_HTTP:-http://127.0.0.1:8545}}"
DEPLOYER_KEY="${DEPLOYER_PRIVATE_KEY:?Set DEPLOYER_PRIVATE_KEY in .env}"
ENTRY_POINT="${ENTRY_POINT:-0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108}"

if ! command -v cast >/dev/null 2>&1; then
  echo "cast not found on PATH (install Foundry)." >&2
  exit 1
fi

if ! cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1; then
  echo "Cannot reach RPC at ${RPC_URL}." >&2
  exit 1
fi

code="$(cast code "$ENTRY_POINT" --rpc-url "$RPC_URL" 2>/dev/null || true)"
if [[ -z "$code" || "$code" == "0x" ]]; then
  echo "No EntryPoint bytecode at ${ENTRY_POINT}. Run ./scripts/deploy-entrypoint.sh first." >&2
  exit 1
fi

echo "Deploying demo contracts to ${RPC_URL} (EntryPoint ${ENTRY_POINT})..."
export DEMO_ADDRESSES_JSON="${DEMO_ADDRESSES_JSON:-$ROOT/cache/demo-addresses.json}"
cd "$ROOT"
forge script script/DeployAnvilDemo.s.sol:DeployAnvilDemo \
  --rpc-url "$RPC_URL" \
  --broadcast \
  --private-key "$DEPLOYER_KEY"

JSON_PATH="${DEMO_ADDRESSES_JSON:-$ROOT/cache/demo-addresses.json}"
if [[ -f "$JSON_PATH" ]]; then
  echo "Wrote ${JSON_PATH}"
  cat "$JSON_PATH"
fi
