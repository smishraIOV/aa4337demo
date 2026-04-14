# Using a real bundler (rundler)

This walkthrough mirrors `test/AAV08Flow.t.sol`: a counterfactual `SimpleAccount`, `initCode` that calls `SimpleAccountFactory.createAccount`, and `callData` that calls `executeBatch` with **approve(paymaster)**, **approve(swap)**, then **`swapExactIn`**. Gas is still sponsored from the paymaster’s **EntryPoint ETH deposit**; the repo paymaster (`TokenCompensatingPaymaster`) then **pulls MTK from the account in `postOp`** to compensate (same pricing as the Forge test: `1e18` fixed point). The only architectural change from the Forge test is **how the user operation is submitted**: the bundler’s **ERC-7769** JSON-RPC (`eth_estimateUserOperationGas`, `eth_sendUserOperation`) instead of Solidity calling `EntryPoint.handleOps` directly.

## Prerequisites

- [Rundler](https://github.com/alchemyplatform/rundler) installed and on your `PATH` as `rundler`.
- Node.js (for `lib/account-abstraction` deploy and for the demo client).
- Foundry (`forge`, `anvil`).

## Steps (suggested order)

1. **Chain** — start Anvil (Cancun, chain id 31337):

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
     --private-key <funded_anvil_account>
   ```

   Output file: `cache/anvil-demo-addresses.json` (`token`, `swap`, `paymaster`). The demo client reads this path by default (`../cache/anvil-demo-addresses.json` relative to `client/`), or set `DEMO_ADDRESSES_JSON` to an absolute path.

4. **Bundler** — in another terminal:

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

### Environment variables (optional)

| Variable | Purpose |
|----------|---------|
| `NODE_HTTP` | Anvil JSON-RPC (default `http://127.0.0.1:8545`). |
| `BUNDLER_RPC` | Rundler HTTP (default `http://127.0.0.1:3000`). |
| `ENTRY_POINT` | EntryPoint address (default canonical v0.8). |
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

The Node client (`client/send-rundler-demo.mjs`) builds the same `executeBatch` calldata, packs signing with `EntryPoint.getUserOpHash`, and uses the ERC-7769-style user operation object expected by Rundler (`factory` / `factoryData`, separate paymaster fields, etc.).
