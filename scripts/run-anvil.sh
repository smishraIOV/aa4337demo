#!/usr/bin/env bash
# Local chain on chain id 31337. Anvil defaults to the latest hardfork (Prague on recent
# Foundry), which includes EIP-1153 (transient storage) required by EntryPoint v0.8 and
# EIP-7702 (set EOA code). No --hardfork flag needed.
# "$@" — Forward any extra arguments you pass to the script (e.g. ./scripts/run-anvil.sh --block-time 1) straight to anvil.
exec anvil --chain-id 31337 "$@"
