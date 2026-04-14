#!/usr/bin/env bash
# Local chain with Cancun opcodes (EIP-1153 transient storage) required by EntryPoint v0.8.
# "$@" — Forward any extra arguments you pass to the script (e.g. ./scripts/run-anvil.sh --block-time 1) straight to anvil.
exec anvil --chain-id 31337 --hardfork cancun "$@"
