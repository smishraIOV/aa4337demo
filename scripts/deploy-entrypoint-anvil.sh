#!/usr/bin/env bash
# Back-compat wrapper; use deploy-entrypoint.sh for any RPC (Anvil, op-rsk, etc.).
exec "$(cd "$(dirname "$0")" && pwd)/deploy-entrypoint.sh" "$@"
