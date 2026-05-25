# Hands on with ERC-4337

Demo of account abstraction: batched calls (`approve` + `swap`) with paymaster gas sponsorship and ERC-20 compensation in `postOp`. UserOps are submitted to a bundler (Rundler).

**EntryPoint v0.8** at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108` ([release](https://github.com/eth-infinitism/account-abstraction/releases/tag/v0.8.0), [Etherscan](https://etherscan.io/address/0x4337084d9e255ff0702461cf8895ce9e3b5ff108)). Native EIP-7702 support.

Two paths run the same batch — **approve paymaster → approve swap → swapExactIn**:

| Path | How the UserOp is submitted |
|------|-----------------------------|
| **Forge test** | `EntryPoint.handleOps` in-process |
| **Live chain + Rundler** | Bundler JSON-RPC (`eth_sendUserOperation`) |

Forge walkthrough: [solidityTestWalkthru.md](solidityTestWalkthru.md).

## Forge test

```bash
forge test -vv
```

Integration tests: `test/AAV08Flow.t.sol` (SimpleAccount), `test/AA7702Flow.t.sol` (EIP-7702).

## Live chain + Rundler

Target workflow — mirrors `AAV08Flow.t.sol` on a running chain. Rundler is vendored at `vendor/rundler` ([submodule](.gitmodules)).

**Prerequisites:** Foundry, Node.js, Rust/Cargo, `protoc` (`brew install protobuf` on macOS).

**One-time — build Rundler:**

```bash
git submodule update --init vendor/rundler
./scripts/bootstrap-vendor-rundler.sh
```

**Config:**

| Network | Template | Chain id |
|---------|----------|----------|
| Local Anvil | `cp .env.example .env` | 31337 |
| op-rsk | `cp .env.example.op-rsk .env` | 200133 |

Scripts and `client/` load `.env` automatically.

**Anvil only** — start the chain first:

```bash
./scripts/run-anvil.sh   # Prague hardfork, chain id 31337
```

**Run (Rundler in a separate terminal):**

```bash
./scripts/deploy-entrypoint.sh    # EntryPoint + SimpleAccountFactory (CREATE2)
./scripts/deploy-demo.sh          # mocks + paymaster + 7702 delegate → cache/demo-addresses.json
./scripts/run-rundler.sh          # bundler on http://127.0.0.1:3000

# Pick one:
./scripts/run-rundler-demo.sh         # SimpleAccount + factory
./scripts/run-rundler-demo-7702.sh    # EIP-7702 EOA + delegate (see below)
```

**Keys:** `DEPLOYER_PRIVATE_KEY` pays for deploys, mints, paymaster deposit, and bundle txs. `DEMO_OWNER_PRIVATE_KEY` signs UserOps and must match the account owner.

Keep `ENTRY_POINT`, `ENTRY_POINT_VERSION` (`.env`), and `ENABLED_ENTRY_POINTS` (`run-rundler.sh`) in sync — mismatched v0.7/v0.8 hashing causes `-32507`.

**Preflight (op-rsk):** `bash ./scripts/diagnose-network.sh`

### Expected output — SimpleAccount

```text
Counterfactual sender 0x... (will be created via initCode)
Minted 100 MTK to 0x...
eth_estimateUserOperationGas { ... }
eth_sendUserOperation userOpHash 0x...
Receipt {
  success: true,
  txHash: '0x...'
}
token.allowance(sender, swap) 0
token.balanceOf(paymaster) after (ERC-20 compensation) ...
token.balanceOf(sender) after ...
```

### Expected output — EIP-7702

First run sets delegation (type-4 tx via `cast`); subsequent runs skip if already delegated:

```text
7702 + Rundler demo
  sender (EOA): 0x7986b3DF570230288501EEa3D890bd66948C9B79
  delegate: 0x5159345aaB821172e795d56274D0f5FDFdC6aBD9
7702 delegation already set on 0x7986b3DF570230288501EEa3D890bd66948C9B79
Minted 100 MTK to 0x7986b3DF570230288501EEa3D890bd66948C9B79
eth_estimateUserOperationGas {
  preVerificationGas: '0x3d090',
  callGasLimit: '0x1e8480',
  verificationGasLimit: '0xc3500',
  paymasterVerificationGasLimit: '0x61a80'
}
eth_sendUserOperation userOpHash 0x88347ea8e85d70865be6a63eac23d66d7c9f8699ac3730af506a0ccf941687c2
Receipt {
  success: true,
  txHash: '0x835ee3b6abe555e1fec6c309994a4d86a5a7ce7630f14fe15b638377fc5c7509'
}
token.allowance(sender, swap) 0
token.balanceOf(paymaster) after (ERC-20 compensation) 1328130114075302
token.balanceOf(sender) after 99999429335864875242
```

## EIP-7702 (optional)

Same batch, but the **sender is an EOA** delegated to `Simple7702Account` via EIP-7702.

| Path | Delegation | Command |
|------|------------|---------|
| **Forge** | `signDelegation` / `attachDelegation` | `forge test --match-contract AA7702Flow -vv` |
| **Live + Rundler** | Type-4 tx (`cast send --auth`) | `./scripts/set-7702-delegation.sh` then `./scripts/run-rundler-demo-7702.sh` |

`deploy-demo.sh` deploys the delegate (`simple7702Delegate` in `cache/demo-addresses.json`). Once delegated, UserOps **omit** `factory`/`initCode`.

**Delegation:** `client/lib/7702.mjs` calls `cast send --auth <delegate>` (requires `cast` on `PATH`). Preflight: owner EOA must have no pending txs (`latest == pending`). On op-rsk, network gas is applied via `cast gas-price` (disable with `DELEGATION_USE_NETWORK_GAS=0`).

**Verify on-chain:**

```bash
cast code <OWNER_EOA> --rpc-url http://127.0.0.1:8545
# expected: 0xef0100<simple7702Delegate without 0x prefix>
```

Clear delegation (restore pure EOA): `cast send "$EOA" --value 0 --auth 0x0000000000000000000000000000000000000000 ...`

Shared client helpers: `client/lib/` (`config`, `rundler`, `demo`, `7702`).

## op-rsk (chain id 200133)

Rootstock OP L2 at `http://127.0.0.1:8545`. Use `.env.example.op-rsk` (`CHAIN_SPEC=bundler/aa4337-op-rsk.toml`).

| Item | Notes |
|------|--------|
| EntryPoint + factory | CREATE2 — `./scripts/deploy-entrypoint.sh` |
| Demo contracts | `./scripts/deploy-demo.sh` → `cache/demo-addresses.json` |
| Paymaster deposit | `PAYMASTER_DEPOSIT_WEI` in `.env` → `paymaster.deposit()` in `./scripts/deploy-demo.sh` (EntryPoint balance). **Capped at 0.2 ETH.** Rundler `-32508` checks deposit ≥ `(gas limits sum) × maxFeePerGas` — use `MAX_FEE_PER_GAS=55000000000` (~55 gwei; ~3.6M gas → 0.198 ETH prefund). |
| Chain RPC | Needs `debug_traceCall` + `eth_getLogs` for Rundler send/receipt |
| SimpleAccount demo | `./scripts/run-rundler-demo.sh` ✓ |
| 7702 demo | `./scripts/set-7702-delegation.sh` + `./scripts/run-rundler-demo-7702.sh` ✓ |

Run scripts with `bash ./scripts/….sh` so `.env` loads correctly.
