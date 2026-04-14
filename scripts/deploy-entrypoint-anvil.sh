#!/usr/bin/env bash

#turns on stricter shell behavior so the script fails fast,
# e.g. one failed yarn/hardhat step stops the script and surfaces the error.
set -euo pipefail


# Deploy EntryPoint v0.8 (and optional factory) at canonical CREATE2 addresses on the RPC
# listening on http://127.0.0.1:8545 (e.g. Anvil from scripts/run-anvil.sh).
#
# Requires Node + Yarn in lib/account-abstraction.

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AA="$ROOT/lib/account-abstraction"

cd "$AA"
if [[ ! -d node_modules ]]; then
  yarn install
fi
yarn deploy --network dev
