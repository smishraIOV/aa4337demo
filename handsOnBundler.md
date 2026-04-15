# Using a real bundler (rundler)

This walkthrough mirrors `test/AAV08Flow.t.sol`: a `SimpleAccount`, `initCode` that calls `SimpleAccountFactory.createAccount`, and `callData` that calls `executeBatch` with **approve(paymaster)**, **approve(swap)**, then **`swapExactIn`**. Gas is still sponsored from the paymaster’s **EntryPoint ETH deposit**; the repo paymaster (`TokenCompensatingPaymaster`) then **pulls MTK from the account in `postOp`** to compensate (same pricing as the Forge test: `1e18` fixed point). The only architectural change from the Forge test is **how the user operation is submitted**: the bundler’s **ERC-7769** JSON-RPC (`eth_estimateUserOperationGas`, `eth_sendUserOperation`) instead of Solidity calling `EntryPoint.handleOps` directly.

## Prerequisites

- **Rundler** is vendored as a **git submodule** at [`vendor/rundler`](vendor/rundler). You build it once (see below); `./scripts/run-rundler.sh` will use `vendor/rundler/target/release/rundler` automatically when **`RUNDLER` is unset** and that file exists. You can still set **`RUNDLER`** for a single shell to another binary—no global `PATH` change required.
- Node.js (for `lib/account-abstraction` deploy and for the demo client).
- Foundry (`forge`, `anvil`).
- Rust / Cargo and the other toolchain notes in [Rundler developing.md](https://github.com/alchemyplatform/rundler/blob/main/docs/developing.md).
- **Protocol Buffers compiler (`protoc`)** on your `PATH` (Rundler’s Rust build generates code from `.proto` files). Check with `protoc --version`. **macOS (Homebrew):** `brew install protobuf`. **Debian/Ubuntu:** `sudo apt install protobuf-compiler`. If `protoc` is installed in a non-standard location, set **`PROTOC`** to the full path of the binary for the bootstrap run only (the script does not change your global `PATH`).

### Installing Rundler (submodule + local bootstrap)

Rundler is declared in this repo’s [`.gitmodules`](.gitmodules) as **`vendor/rundler`**. If you cloned aa4337 without submodules, you need this checkout before bootstrap (use `--recursive` if you want every submodule in the repo; `bootstrap-vendor-rundler.sh` also runs `git submodule update --init` inside `vendor/rundler`).

1. **Fetch the Rundler submodule** (from the aa4337 repo root):

   ```bash
   git submodule update --init vendor/rundler
   ```

2. **Bootstrap and build** — run:

   ```bash
   ./scripts/bootstrap-vendor-rundler.sh
   ```

   **What this script does (so you can reproduce or debug it):**

   - **Submodule URLs inside `vendor/rundler` only:** Rundler depends on **bundler-spec-tests** and nested repos such as **@rip7560_contracts**. Upstream `.gitmodules` may use **`git@github.com:`** SSH URLs. Some Git builds (notably **Apple Command Line Tools**) still clone nested submodules over SSH and ignore `url.*.insteadOf`, so the script sets **local** `git config` under `vendor/rundler` to prefer **HTTPS** for those entries, then runs a **phased** `git submodule update` so **@rip7560** is pointed at HTTPS **before** any recursive clone touches it. Nothing is written to your **global** Git config.
   - **`forge-std` symlinks:** Rundler’s contracts build runs Foundry from **`v0_6` / `v0_7`** trees that share `common` imports; the script creates **relative** symlinks to `forge-std` under `vendor/rundler/crates/contracts/contracts/{v0_6,v0_7}/lib/` so those builds resolve. Your on-chain walkthrough is still **EntryPoint v0.8**; older version trees are compiled only as part of Rundler’s own build.
   - **`cargo build --release --all --all-features`:** Produces `vendor/rundler/target/release/rundler` (the script does **not** use upstream’s default dev-profile `make build`). If **`protoc`** is missing, the script exits with a hint (same as installing via Homebrew above, or set **`PROTOC`**).
   - **Parent `git status` and “untracked content”:** The `forge-std` symlinks above are **not** tracked files in upstream Rundler, so without help Git would report them as untracked inside the submodule and the aa4337 root would show `vendor/rundler (untracked content)`. The bootstrap script appends those two paths to the submodule’s **local** `.git/info/exclude` (via `git rev-parse --git-path`, which works when `.git` is a **gitfile**). That only affects your clone; it is not committed. Re-run bootstrap after a fresh submodule checkout if you still see that message.

3. **Run the bundler** — same as before; if the binary from step 2 exists, no extra env is needed:

   ```bash
   ./scripts/run-rundler.sh
   ```


## Steps (suggested order)

1. **Chain** — start Anvil (chain id **31337**) with the **Cancun** hardfork. Cancun enables **EIP-1153** transient storage (`TSTORE` / `TLOAD`), which the **v0.8 EntryPoint** uses; without Cancun, local runs can fail with invalid opcode / unexpected reverts. This matches `foundry.toml` (`evm_version = "cancun"`).

   ```bash
   ./scripts/run-anvil.sh
   ```

2. **EntryPoint + `SimpleAccountFactory`** — deterministic v0.8 deploy (Node + Yarn in the submodule; first run installs dependencies):

   ```bash
   ./scripts/deploy-entrypoint-anvil.sh
   ```

   This runs `yarn deploy --network dev` in `lib/account-abstraction`. You should get EntryPoint at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108` and `SimpleAccountFactory` at `0x13E9ed32155810FDbd067D4522C492D6f68E5944` for tooling that expects those addresses.

3. **Mocks + paymaster** — from the **repository root**, deploy `MockERC20`, `MockSwap`, and `TokenCompensatingPaymaster` (same token for swap and for post-compensation), fund the paymaster, deposit on the EntryPoint, and write contract addresses for the client:

   ```bash
   forge script script/DeployAnvilDemo.s.sol:DeployAnvilDemo \
     --rpc-url http://127.0.0.1:8545 \
     --broadcast \
     --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 #anvil acc0
   ```

   Forge may print **absolute** paths when it saves broadcast / cache run metadata (e.g. `broadcast/DeployAnvilDemo.s.sol/31337/run-latest.json` and `cache/DeployAnvilDemo.s.sol/31337/run-latest.json`). Those are the same artifacts as the **repo-relative** paths just shown—prefer relative paths in notes, docs, and commits so they read the same on any machine.

   `<funded_anvil_account>` is not stored anywhere in this repo: it is whatever key you pass on the command line (usually Anvil’s first account, same well-known dev key as in `scripts/run-rundler.sh`’s `SIGNER_PRIVATE_KEYS` default — safe for local chains only).

   **Two keys on purpose:** Anvil **#0** (`0xac0974…`) pays for **normal transactions** (this `forge script`, the client’s `mint`, and Rundler’s bundle txs). The **wallet owner** key (`DEMO_OWNER_PRIVATE_KEY`, default `…0a11ce`, same as `AAV08Flow.t.sol`) is **only** for **signing** the `UserOperation`; it must match the `owner` passed in `createAccount` / `getAddress`. Mixing them up does not explain `-32507` by itself, but signing with a key that is **not** that owner would.

   Output file: `cache/anvil-demo-addresses.json` (`token`, `swap`, `paymaster`). The demo client reads this path by default (`../cache/anvil-demo-addresses.json` relative to `client/`), or set `DEMO_ADDRESSES_JSON` (relative to repo root is fine).

4. **Bundler** — first time (or after upgrading the submodule), complete **Installing Rundler** above. Then in another terminal:

   ```bash
   ./scripts/run-rundler.sh
   ```

   [bundler/aa4337-anvil.toml](bundler/aa4337-anvil.toml) is the default chain spec. The script sets `ENABLED_ENTRY_POINTS=v0.8`, relaxes stake for local dev (`MIN_STAKE_VALUE`, `MIN_UNSTAKE_DELAY`), and defaults **`SIGNER_PRIVATE_KEYS`** to Anvil’s first test private key so Rundler can submit `handleOps` bundle transactions.

   Rundler’s JSON-RPC server defaults to **port 3000** (`http://127.0.0.1:3000`). Override with `BUNDLER_RPC` when running the client.

5. **Client** — submit the user operation:

   ```bash
   ./scripts/run-rundler-demo.sh
   ```

   Or manually: `cd client && npm install && node send-rundler-demo.mjs`.

   - **EntryPoint version vs hashing:** In `client/send-rundler-demo.mjs`, keep **`ENTRY_POINT_VERSION`** (defaults to `0.8` in code) in sync with the EntryPoint you actually deploy and with **`ENABLED_ENTRY_POINTS`** in `./scripts/run-rundler.sh`. Set **`ENTRY_POINT`** (env) to that contract’s address. viem’s **`getUserOperationHash`** picks different digest rules by version (for example **v0.8** uses EIP-712 over `PackedUserOperation`; **v0.7** does not). If you pointed the stack at a **v0.7** EntryPoint, you would change both **`ENTRY_POINT`** and **`ENTRY_POINT_VERSION`** to match; otherwise signatures will not verify (`-32507`).

### Environment variables (optional)

| Variable | Purpose |
|----------|---------|
| `NODE_HTTP` | Anvil JSON-RPC (default `http://127.0.0.1:8545`). |
| `RUNDLER` | Path to `rundler` binary; if unset and `vendor/rundler/target/release/rundler` exists, `run-rundler.sh` uses that (no `PATH` change). |
| `BUNDLER_RPC` | Rundler HTTP (default `http://127.0.0.1:3000`). |
| `ENTRY_POINT` | EntryPoint address (default canonical v0.8). Must match **`ENTRY_POINT_VERSION`** in `send-rundler-demo.mjs` (not an env var today—edit the constant if you switch EP version). |
| `SIMPLE_ACCOUNT_FACTORY` | Factory address (default matches AA deploy above). |
| `DEMO_OWNER_PRIVATE_KEY` | Signs the user op; default matches the small test key used in `AAV08Flow.t.sol`. |
| `DEPLOYER_PRIVATE_KEY` | Funds the `mint` transaction to the counterfactual account (default Anvil account #0). |
| `DEMO_ADDRESSES_JSON` | Override path to the JSON written in step 3. |

## Stopping services

Everything in this flow is either a **long-running terminal process** you started yourself or **one-shot commands** that exit on their own.

**One-shot (no shutdown):** `deploy-entrypoint-anvil.sh`, `forge script … DeployAnvilDemo`, and `./scripts/run-rundler-demo.sh` / `node send-rundler-demo.mjs` finish when the command completes. Nothing keeps running afterward.

**Long-running — stop each in the terminal where it is running:**

| What | Default port | How to stop |
|------|----------------|-------------|
| **Anvil** | `8545` (RPC) | Focus that terminal and press **Ctrl+C**. If it runs in the background, use `lsof -i :8545` (or your RPC port), then `kill <pid>` for that process only—avoid `pkill anvil` if other Anvil instances should keep running. |
| **Rundler** (`./scripts/run-rundler.sh`) | `3000` (JSON-RPC); pool/builder use other ports only in distributed mode | **Ctrl+C** in that terminal, or `lsof -i :3000` then `kill <pid>`. Use `pkill` only if you are sure no other Rundler should stay up. |

Stop **Rundler first** (so it is not calling a chain that is about to disappear), then **Anvil**, unless you still need the chain for something else.

There is no separate “install” daemon: `npm install` in `client/` or `lib/account-abstraction` only updates files on disk.

## Troubleshooting

If the demo prints **`ECONNREFUSED`** / “cannot reach bundler” on **port 3000**, Rundler is not running (or `BUNDLER_RPC` points at the wrong URL). Start **`./scripts/run-rundler.sh`** in its own terminal **before** `./scripts/run-rundler-demo.sh`, and keep it running.

**`AA23 reverted`** from `eth_estimateUserOperationGas` means the EntryPoint’s call to **`validateUserOp` on the account reverted** (often an **invalid signature**: `ECDSA.recover` must not get malformed `r|s|v` bytes). The demo client signs with the owner key **before** estimating and again **after** gas fields are filled, matching `SimpleAccount` and the same digest viem uses for that EntryPoint version.

**`-32507` / “Invalid account signature”** on `eth_sendUserOperation` means simulation saw **`SIG_VALIDATION_FAILED`** (wrong digest vs signature): the user op Rundler builds from your JSON must match what you signed. The demo hashes with viem **`getUserOperationHash`** (same RPC-shaped fields as the bundler) and only re-signs after estimate when the digest changes.

If `eth_estimateUserOperationGas` or mempool simulation fails on a toy paymaster, try running Rundler with **`--unsafe`** (see [Rundler CLI](https://github.com/alchemyplatform/rundler/blob/main/docs/cli.md)) for **local debugging only** — it relaxes simulation rules.

If bundling seems idle, confirm Rundler logs and that the signer account has ETH on Anvil.

## Same `callData` shape as the Forge test

Reference `SimpleAccount` uses **`executeBatch(Call[])`** with `Call { target, value, data }` — the same batching idea as separate `dest` / `value` / `func` arrays in other wallets. The first inner call approves the paymaster on the mock ERC-20 so `postOp` can `transferFrom` the account after the swap path runs.

```solidity
function test_handleOps_executeBatch_approveAndSwap_withPaymaster() public {
    BaseAccount.Call[] memory calls = new BaseAccount.Call[](3);
    calls[0] = BaseAccount.Call({
        target: address(token),
        value: 0,
        data: abi.encodeWithSelector(IERC20.approve.selector, address(paymaster), type(uint256).max)
    });
    calls[1] = BaseAccount.Call({
        target: address(token),
        value: 0,
        data: abi.encodeWithSelector(IERC20.approve.selector, address(swap), uint256(1 ether))
    });
    calls[2] = BaseAccount.Call({
        target: address(swap),
        value: 0,
        data: abi.encodeWithSelector(MockSwap.swapExactIn.selector, uint256(1 ether))
    });
    bytes memory callData = abi.encodeCall(BaseAccount.executeBatch, (calls));
}
```

The Node client (`client/send-rundler-demo.mjs`) builds the same `executeBatch` calldata, hashes the user op with viem **`getUserOperationHash`** for **EntryPoint v0.8** (EIP-712), and sends the ERC-7769-style JSON object Rundler expects (`factory` / `factoryData`, separate paymaster fields, etc.).
