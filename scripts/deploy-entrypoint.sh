#!/usr/bin/env bash
# Deploy EntryPoint v0.8 + SimpleAccountFactory at canonical CREATE2 addresses on RPC_URL.
#
# Skips when both contracts already have bytecode. On chains other than 31337/1337, passes
# --simple-account-factory so upstream hardhat-deploy does not skip the factory.
#
# Requires: cast, Node + Yarn in lib/account-abstraction, DEPLOYER_PRIVATE_KEY in .env for
# non-Anvil chains (see config/hardhat-aa-deploy.ts).

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AA="$ROOT/lib/account-abstraction"

# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

RPC_URL="${RPC_URL:-${NODE_HTTP:-http://127.0.0.1:8545}}"
ENTRYPOINT="0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108"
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

if ! CHAIN_ID_ON_RPC="$(cast chain-id --rpc-url "$RPC_URL" 2>/dev/null)"; then
  echo "Cannot reach RPC at ${RPC_URL}." >&2
  exit 1
fi

echo "RPC: ${RPC_URL} (chain id ${CHAIN_ID_ON_RPC})"

if [[ -n "${CHAIN_ID:-}" && "${CHAIN_ID}" != "${CHAIN_ID_ON_RPC}" ]]; then
  echo "Warning: CHAIN_ID in .env (${CHAIN_ID}) != RPC chain id (${CHAIN_ID_ON_RPC})." >&2
fi

if [[ -z "${DEPLOYER_PRIVATE_KEY:-}" ]]; then
  echo "Warning: DEPLOYER_PRIVATE_KEY unset; hardhat will use the default test mnemonic." >&2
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
  echo "Deploying EntryPoint v0.8 and SimpleAccountFactory..."
fi

cd "$AA"
if [[ ! -d node_modules ]]; then
  yarn install
fi

deploy_args=(deploy --network aa4337)
if [[ "$factory_exists" != true ]]; then
  deploy_args+=(--simple-account-factory)
fi

export HARDHAT_CONFIG="$ROOT/config/hardhat-aa-deploy.ts"
echo "Running: yarn ${deploy_args[*]}"
yarn "${deploy_args[@]}"

echo ""
echo "Verify:"
echo "  cast code ${ENTRYPOINT} --rpc-url ${RPC_URL}"
echo "  cast code ${SIMPLE_ACCOUNT_FACTORY} --rpc-url ${RPC_URL}"
