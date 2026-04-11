#!/usr/bin/env bash
# Local chain with Cancun opcodes (EIP-1153 transient storage) required by EntryPoint v0.8.
exec anvil --chain-id 31337 --hardfork cancun "$@"
