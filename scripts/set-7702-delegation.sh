#!/usr/bin/env bash
# Type-4 EIP-7702 delegation on the demo owner EOA (same as client/lib/7702.mjs).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

RPC_URL="${RPC_URL:-${NODE_HTTP:-http://127.0.0.1:8545}}"
JSON="${DEMO_ADDRESSES_JSON:-$ROOT/cache/demo-addresses.json}"
DELEGATE="${SIMPLE7702_DELEGATE:-$(node -p "JSON.parse(require('fs').readFileSync('$JSON','utf8')).simple7702Delegate")}"
OWNER_PK="${DEMO_OWNER_PRIVATE_KEY:?Set DEMO_OWNER_PRIVATE_KEY in .env}"
OWNER="${DELEGATION_EOA:-$(cast wallet address --private-key "$OWNER_PK")}"
GAS_LIMIT="${DELEGATION_GAS_LIMIT:-100000}"

if [[ -z "$DELEGATE" ]]; then
  echo "No simple7702Delegate in $JSON (run ./scripts/deploy-demo.sh)." >&2
  exit 1
fi

EXPECTED="0xef0100${DELEGATE#0x}"
CODE="$(cast code "$OWNER" --rpc-url "$RPC_URL")"
if [[ "$(echo "$CODE" | tr '[:upper:]' '[:lower:]')" == "$(echo "$EXPECTED" | tr '[:upper:]' '[:lower:]')" ]]; then
  echo "7702 delegation already set on $OWNER"
  exit 0
fi

LATEST="$(cast nonce "$OWNER" --rpc-url "$RPC_URL" --block latest)"
PENDING="$(cast nonce "$OWNER" --rpc-url "$RPC_URL" --block pending)"
if [[ "$PENDING" != "$LATEST" ]]; then
  echo "EOA has pending txs (latest=$LATEST pending=$PENDING). Clear mempool first." >&2
  exit 1
fi

GAS_ARGS=()
if [[ "${DELEGATION_USE_NETWORK_GAS:-1}" != "0" ]]; then
  GP="$(cast gas-price --rpc-url "$RPC_URL")"
  GAS_ARGS=(--priority-gas-price "$GP" --gas-price "$((GP * 11 / 10))")
fi

echo "Setting 7702 delegation: $OWNER -> $DELEGATE"
cast send "$OWNER" --value 0 --auth "$DELEGATE" \
  --private-key "$OWNER_PK" --rpc-url "$RPC_URL" \
  --gas-limit "$GAS_LIMIT" "${GAS_ARGS[@]}"

echo "Code: $(cast code "$OWNER" --rpc-url "$RPC_URL")"
