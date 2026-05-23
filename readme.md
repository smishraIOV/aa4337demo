# Hands on with ERC-4337
Demo of account abstraction: batched calls (e.g. `approve` and `swap`) and sponsored gas payment through a paymaster using erc20. Userops are submitted to a bundler (a service).


**EntryPoint v0.8** at `0x4337084d9e255ff0702461cf8895ce9e3b5ff108` ([release](https://github.com/eth-infinitism/account-abstraction/releases/tag/v0.8.0), [Etherscan](https://etherscan.io/address/0x4337084d9e255ff0702461cf8895ce9e3b5ff108)). This version has native compatibility with EIP-7702.


Two demos run the same flow — **approve paymaster → approve swap → swapExactIn** with paymaster gas sponsorship and ERC-20 compensation in `postOp`:

| Path | How the UserOp is submitted |
|------|-----------------------------|
| **Forge test** | Solidity calls `EntryPoint.handleOps` in-process |
| **Anvil + Rundler** | Real bundler JSON-RPC (`eth_sendUserOperation`) |

Details of the Forge test: [solidityTestWalkthru.md](solidityTestWalkthru.md).

## Forge test
This is useful as one perspective or conceptual illustration

```bash
forge test -vv
```

Integration tests: `test/AAV08Flow.t.sol` (SimpleAccount), `test/AA7702Flow.t.sol` (EIP-7702, see below).

## Anvil + Rundler
This is the actual target workflow with a services layer (bundler, paymaster) - which emphasizes the off-chain nature of erc-4337. The flow Mirrors `AAV08Flow.t.sol` on a live chain. Rundler (a rust based bundler implementation) is vendored at `vendor/rundler` ([submodule](.gitmodules)).

**Prerequisites:** Foundry, Node.js, Rust/Cargo, `protoc` (`brew install protobuf` on macos).

**One-time — build Rundler:**

```bash
git submodule update --init vendor/rundler
./scripts/bootstrap-vendor-rundler.sh   # needs protoc; writes vendor/rundler/target/release/rundler
```

**Config (optional locally; use for other networks):** `cp .env.example .env` — scripts and the `client/` demos load it automatically. See `.env.example` for all variables.

**Run (separate terminals for Anvil and Rundler):**

```bash
# 0. Chain (Prague default; chain id 31337)
./scripts/run-anvil.sh

# 1. EntryPoint + SimpleAccountFactory (CREATE2; skips if already deployed)
./scripts/deploy-entrypoint-anvil.sh

# 2. Mocks + paymaster + 7702 delegate → cache/anvil-demo-addresses.json
source scripts/load-env.sh && load_repo_env "$(pwd)"
forge script script/DeployAnvilDemo.s.sol:DeployAnvilDemo \
  --rpc-url "${NODE_HTTP:-http://127.0.0.1:8545}" \
  --broadcast \
  --private-key "${DEPLOYER_PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}"

# 3. Bundler (JSON-RPC default http://127.0.0.1:3000)
./scripts/run-rundler.sh

# 4. Submit UserOp — pick one:
./scripts/run-rundler-demo.sh          # SimpleAccount + factory (default)
./scripts/run-rundler-demo-7702.sh   # EIP-7702 EOA + delegate (optional)
```

**Optional — delegate only:** if token/swap/paymaster are already in `cache/anvil-demo-addresses.json` and you do not want to redeploy them:

```bash
./scripts/deploy-7702-delegate.sh
```

Expected addresses after step 1: EntryPoint `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108`, factory `0x13E9ed32155810FDbd067D4522C492D6f68E5944`.

**Two keys:** `DEPLOYER_PRIVATE_KEY` (Anvil #0) pays for deploys, mints, and bundle txs. `DEMO_OWNER_PRIVATE_KEY` (default `…0a11ce`, same as the Forge test) **only signs** the UserOp and must match the account `owner`.

Keep `ENTRY_POINT`, `ENTRY_POINT_VERSION` (`.env`), and `ENABLED_ENTRY_POINTS` (`run-rundler.sh`) in sync — mismatched v0.7/v0.8 hashing causes `-32507`.

**Stop:** Ctrl+C Rundler first, then Anvil (ports 3000 / 8545).

## EIP-7702 (optional)

Same approve/swap/paymaster batch, but the **sender is an EOA** that delegates to a `Simple7702Account`-style implementation via EIP-7702.

| Path | Delegation | Submit |
|------|------------|--------|
| **Forge** | Foundry cheatcodes (`signDelegation` / `attachDelegation`) | `forge test --match-contract AA7702Flow -vv` |
| **Anvil + Rundler** | Type-4 tx (`signAuthorization`) before the UserOp | `./scripts/run-rundler-demo-7702.sh` |

Step 2 of the Anvil flow deploys the **`Simple7702Account` delegate** (`simple7702Delegate` in `cache/anvil-demo-addresses.json`). Once the EOA is delegated, UserOps must **omit** `factory`/`initCode` — Rundler's precheck rejects nonempty initCode when the sender already has 7702 code.

Shared client helpers live under `client/lib/` (`config`, `rundler`, `demo`, `7702`).
