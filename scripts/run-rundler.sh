#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

export NODE_HTTP="${NODE_HTTP:-http://127.0.0.1:8545}"
export ENABLED_ENTRY_POINTS="${ENABLED_ENTRY_POINTS:-v0.8}"
export CHAIN_SPEC="${CHAIN_SPEC:-$ROOT/bundler/aa4337-anvil.toml}"
# Local dev: allow unstaked paymasters / factories (defaults are mainnet-sized).
export MIN_STAKE_VALUE="${MIN_STAKE_VALUE:-0}"
export MIN_UNSTAKE_DELAY="${MIN_UNSTAKE_DELAY:-0}"
# First Anvil account — funds `handleOps` bundle transactions from Rundler.
export SIGNER_PRIVATE_KEYS="${SIGNER_PRIVATE_KEYS:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}"

if ! command -v rundler >/dev/null 2>&1; then
  echo "rundler not found. Install from https://github.com/alchemyplatform/rundler (release binary or cargo)." >&2
  exit 1
fi

exec rundler node "$@"
