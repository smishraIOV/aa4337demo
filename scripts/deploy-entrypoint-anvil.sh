#!/usr/bin/env bash
# Stricter shell: fail fast on errors, unset vars, and pipeline failures.
set -euo pipefail

# Deploy EntryPoint v0.8 (and SimpleAccountFactory on local chain ids) at canonical CREATE2
# addresses on the RPC at RPC_URL (default http://127.0.0.1:8545, e.g. Anvil from run-anvil.sh).
#
# Skips yarn deploy when both contracts already have bytecode at their canonical addresses
# (common on a restarted Anvil or chains where v0.8 is already deployed). hardhat-deploy also
# skips CREATE2 redeploys when re-run, but this check gives an explicit message up front.
#
# Requires: cast, Node + Yarn in lib/account-abstraction.

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AA="$ROOT/lib/account-abstraction"

# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

RPC_URL="${RPC_URL:-${NODE_HTTP:-http://127.0.0.1:8545}}"
# EntryPoint v0.8 CREATE2 address (same on mainnet and local deterministic deploy).
ENTRYPOINT="0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108"
# SimpleAccountFactory CREATE2 address (deployed only on chain id 31337 / 1337 by upstream scripts).
SIMPLE_ACCOUNT_FACTORY="0x13E9ed32155810FDbd067D4522C492D6f68E5944"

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

entrypoint_exists=false
factory_exists=false
if has_contract_code "$ENTRYPOINT"; then
  entrypoint_exists=true
fi
if has_contract_code "$SIMPLE_ACCOUNT_FACTORY"; then
  factory_exists=true
fi

if [[ "$entrypoint_exists" == true && "$factory_exists" == true ]]; then
  echo "EntryPoint v0.8 already at ${ENTRYPOINT}"
  echo "SimpleAccountFactory already at ${SIMPLE_ACCOUNT_FACTORY}"
  echo "Nothing to deploy."
  exit 0
fi

if [[ "$entrypoint_exists" == true ]]; then
  echo "EntryPoint v0.8 already at ${ENTRYPOINT}; deploying remaining contracts..."
else
  echo "Deploying EntryPoint v0.8 and SimpleAccountFactory to ${RPC_URL}..."
fi

cd "$AA"
if [[ ! -d node_modules ]]; then
  yarn install
fi
yarn deploy --network dev
