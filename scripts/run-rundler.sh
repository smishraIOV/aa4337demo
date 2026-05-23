#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/load-env.sh
source "$ROOT/scripts/load-env.sh"
load_repo_env "$ROOT"

export NODE_HTTP="${NODE_HTTP:-http://127.0.0.1:8545}"
export ENABLED_ENTRY_POINTS="${ENABLED_ENTRY_POINTS:-v0.8}"
export CHAIN_SPEC="${CHAIN_SPEC:-$ROOT/bundler/aa4337-anvil.toml}"
# Local dev: allow unstaked paymasters / factories (defaults are mainnet-sized).
export MIN_STAKE_VALUE="${MIN_STAKE_VALUE:-0}"
export MIN_UNSTAKE_DELAY="${MIN_UNSTAKE_DELAY:-0}"
# First Anvil account — funds `handleOps` bundle transactions from Rundler.
export SIGNER_PRIVATE_KEYS="${SIGNER_PRIVATE_KEYS:-${DEPLOYER_PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}}"
export BUNDLER_RPC="${BUNDLER_RPC:-http://127.0.0.1:3000}"

VENDOR_RUNDLER_RELEASE="$ROOT/vendor/rundler/target/release/rundler"
VENDOR_RUNDLER_DEBUG="$ROOT/vendor/rundler/target/debug/rundler"
if [[ -z "${RUNDLER:-}" ]]; then
  if [[ -x "$VENDOR_RUNDLER_RELEASE" ]]; then
    RUNDLER="$VENDOR_RUNDLER_RELEASE"
  elif [[ -x "$VENDOR_RUNDLER_DEBUG" ]]; then
    RUNDLER="$VENDOR_RUNDLER_DEBUG"
  fi
fi
RUNDLER="${RUNDLER:-rundler}"

if [[ "${RUNDLER}" == */* ]]; then
  if [[ ! -x "${RUNDLER}" ]]; then
    echo "RUNDLER=${RUNDLER} is not an executable file." >&2
    exit 1
  fi
  RUNDLER_CMD="${RUNDLER}"
else
  RUNDLER_CMD="$(command -v "${RUNDLER}" 2>/dev/null || true)"
  if [[ -z "${RUNDLER_CMD}" ]]; then
    cat >&2 <<EOF
rundler not found (RUNDLER=${RUNDLER}).

Build the submodule copy (no global PATH change):

  git submodule update --init vendor/rundler
  ./scripts/bootstrap-vendor-rundler.sh

Then re-run this script (it will use vendor/rundler/target/release/rundler when RUNDLER is unset and that file exists).

Or set RUNDLER to any built binary for this shell only (from repo root), e.g.
  RUNDLER=vendor/rundler/target/release/rundler ./scripts/run-rundler.sh

Upstream: https://github.com/alchemyplatform/rundler/blob/main/docs/developing.md
Hands-on: readme.md → "Anvil + Rundler"
EOF
    exit 1
  fi
fi

echo ""
echo "Starting Rundler (EntryPoint ${ENABLED_ENTRY_POINTS})..."
echo "  Chain RPC:   ${NODE_HTTP}"
echo "  Bundler RPC: ${BUNDLER_RPC}  (set BUNDLER_RPC in .env or the shell to override)"
echo "  Chain spec:  ${CHAIN_SPEC}"
echo "Press Ctrl+C to stop."
echo ""

exec "${RUNDLER_CMD}" node "$@"
