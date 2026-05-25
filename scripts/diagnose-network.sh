#!/usr/bin/env bash
# Preflight checks for the current RPC (Anvil, op-rsk, etc.). Loads .env from repo root.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

RPC="${RPC_URL:-${NODE_HTTP:-http://127.0.0.1:8545}}"
ENTRY_POINT="${ENTRY_POINT:-0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108}"
FACTORY="${SIMPLE_ACCOUNT_FACTORY:-0x13E9ed32155810FDbd067D4522C492D6f68E5944}"
CREATE2="${CREATE2_DEPLOYER:-0x4e59b44847b379578588920ca78fbf26c0b4956c}"
JSON="${DEMO_ADDRESSES_JSON:-$ROOT/cache/demo-addresses.json}"

if [[ -z "${DEPLOYER_PRIVATE_KEY:-}" ]]; then
  echo "DEPLOYER_PRIVATE_KEY unset in .env" >&2
  exit 1
fi

DEPLOYER="$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")"
OWNER="${DEMO_OWNER_ADDRESS:-}"
if [[ -z "$OWNER" && -n "${DEMO_OWNER_PRIVATE_KEY:-}" ]]; then
  OWNER="$(cast wallet address --private-key "$DEMO_OWNER_PRIVATE_KEY")"
fi

code_at() {
  cast code "$1" --rpc-url "$RPC" 2>/dev/null || echo "0x"
}

has_code() {
  local c
  c="$(code_at "$1")"
  [[ -n "$c" && "$c" != "0x" ]]
}

echo "=== Network ==="
CHAIN_ON_RPC="$(cast chain-id --rpc-url "$RPC")"
echo "RPC:              $RPC"
echo "Chain id (RPC):   $CHAIN_ON_RPC"
echo "Chain id (.env):  ${CHAIN_ID:-<unset>}"
echo "Block:            $(cast block-number --rpc-url "$RPC")"
echo "Gas price:        $(cast gas-price --rpc-url "$RPC")"

if [[ -n "${CHAIN_ID:-}" && "$CHAIN_ID" != "$CHAIN_ON_RPC" ]]; then
  echo "WARN: CHAIN_ID in .env does not match RPC." >&2
fi

echo ""
echo "=== Accounts ==="
DEPLOYER_BAL="$(cast balance "$DEPLOYER" --rpc-url "$RPC")"
echo "Deployer:         $DEPLOYER"
echo "  balance:        $DEPLOYER_BAL wei (~$(echo "scale=6; $DEPLOYER_BAL / 10^18" | bc) ETH)"
echo "  nonce:          $(cast nonce "$DEPLOYER" --rpc-url "$RPC")"
if [[ -n "$OWNER" ]]; then
  OWNER_BAL="$(cast balance "$OWNER" --rpc-url "$RPC")"
  echo "Owner:            $OWNER"
  echo "  balance:        $OWNER_BAL wei (~$(echo "scale=6; $OWNER_BAL / 10^18" | bc) ETH)"
fi

echo ""
echo "=== ERC-4337 core (CREATE2) ==="
for label_addr in "CREATE2 deployer:$CREATE2" "EntryPoint:$ENTRY_POINT" "SimpleAccountFactory:$FACTORY"; do
  label="${label_addr%%:*}"
  addr="${label_addr#*:}"
  if has_code "$addr"; then
    echo "OK  $label at $addr"
  else
    echo "MISSING $label at $addr"
  fi
done

echo ""
echo "=== Demo contracts ($JSON) ==="
if [[ -f "$JSON" ]]; then
  for field in token swap paymaster simple7702Delegate; do
    addr="$(node -p "JSON.parse(require('fs').readFileSync('$JSON','utf8')).$field||''")"
    if [[ -z "$addr" || "$addr" == "undefined" ]]; then
      echo "  $field: (not in json)"
    elif has_code "$addr"; then
      echo "OK  $field $addr"
    else
      echo "STALE $field $addr (no code on chain)"
    fi
  done
else
  echo "  (file missing — run ./scripts/deploy-demo.sh)"
fi

echo ""
echo "=== Paymaster deposit sanity ==="
NEED_WEI="${PAYMASTER_DEPOSIT_WEI:-100000000000000000}"
if (( DEPLOYER_BAL < NEED_WEI )); then
  echo "WARN: PAYMASTER_DEPOSIT_WEI=${NEED_WEI}; deployer has ~$(echo "scale=4; $DEPLOYER_BAL / 10^18" | bc) ETH."
  echo "      deploy-demo.sh may revert with OutOfFunds."
else
  echo "OK  deployer balance covers paymaster deposit (${NEED_WEI} wei) + gas headroom."
fi

echo ""
echo "=== Quick tx probe (self-transfer) ==="
START=$(date +%s)
if cast send "$DEPLOYER" --value 0 --gas-limit 22000 --rpc-url "$RPC" \
  --private-key "$DEPLOYER_PRIVATE_KEY" --timeout 60 >/dev/null 2>&1; then
  echo "OK  simple tx mined in ~$(( $(date +%s) - START ))s"
else
  echo "FAIL simple tx (timeout or RPC error) after $(( $(date +%s) - START ))s"
fi

echo ""
echo "=== Bundler ==="
if curl -sf -X POST "${BUNDLER_RPC:-http://127.0.0.1:3000}" \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' \
  | grep -q result; then
  echo "OK  Rundler at ${BUNDLER_RPC:-http://127.0.0.1:3000}"
else
  echo "MISSING Rundler at ${BUNDLER_RPC:-http://127.0.0.1:3000} (start ./scripts/run-rundler.sh)"
fi
