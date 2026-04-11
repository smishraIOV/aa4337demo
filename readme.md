# Hands on with ERC-4337

**This repo’s local Foundry stack targets EntryPoint v0.8** at `0x4337084d9e255ff0702461cf8895ce9e3b5ff108` (see [account-abstraction v0.8.0](https://github.com/eth-infinitism/account-abstraction/releases/tag/v0.8.0) and [Etherscan](https://etherscan.io/address/0x4337084d9e255ff0702461cf8895ce9e3b5ff108)).

On Rootstock, some documentation still references the older **v0.6** EntryPoint at `0x5FF137d4B0fdCD49DCA30C7cF57e578a026d2789`; your **explorer / wallet / bundler** config should match the EntryPoint version actually deployed on the chain you use.

Some users are using smart wallet contracts to interact with ERC4337
* https://rootstock.blockscout.com/address/0x7F6A294720076a877b4fc0B69C01Ba7d36aF77C8
* with implementation based on EtherspotWallet: https://rootstock.blockscout.com/address/0xFB32cEf50cfB0A0F9F6D37A05828b2f56Efdfe20


Aside: The testnet deployment of the core ERC4337 entrypoint contract failed for some reason (an OOG). There is now an EOA there and a contract cannot be deployed there in the future. So we cannot use testnet for testing and will need to rely on testing in other networks such as Anvil, Sepolia, etc.

To get a good idea of how this works, lets try to set up a full erc4337 flow using a local environment such as anvil. We want to reproduce the full flow below.

## Local dev (Anvil + v0.8)

| Step | Command / note |
|------|----------------|
| Unit / integration | `forge test -vv` — deploys a **fresh** `EntryPoint` at an arbitrary address (good for learning traces). Same logic as mainnet; not the fixed `0x4337…` address. |
| Anvil (Cancun / EIP-1153) | `./scripts/run-anvil.sh` |
| Canonical EntryPoint on Anvil | `./scripts/deploy-entrypoint-anvil.sh` — uses `yarn deploy --network dev` in `lib/account-abstraction` (deterministic address for tooling). |
| Bundler | `./scripts/run-rundler.sh` — needs [Rundler](https://github.com/alchemyplatform/rundler) installed; uses [bundler/aa4337-anvil.toml](bundler/aa4337-anvil.toml) and `ENABLED_ENTRY_POINTS=v0.8`. |

Reference `SimpleAccount` uses **`executeBatch(Call[])`** with `Call { target, value, data }` (same batching idea as separate `dest` / `value` / `func` arrays in the narrative below).

## The flow
Here’s the high-level chain for this transaction flow:

1. A bundler sends `handleOps(...)` to the ERC-4337 EntryPoint.
The top-level Ethereum transaction is not sent by the end user directly in the usual EOA way. Instead, a bundler submits the `UserOperation` to the EntryPoint.

2. The EntryPoint receives one `UserOperation` in `ops`.
That `UserOperation` says:
the smart wallet is `sender = 0x7F6A...77C8` 
the wallet is already deployed (`initCode = 0x`)
the wallet should execute some batched calldata
a paymaster is involved via `paymasterAndData`
the wallet owner has signed the op in `signature`

3. The EntryPoint validates the `UserOperation`.
During validation, it calls into the smart wallet’s validation logic. In this wallet, `_validateSignature(...)` checks that the `userOpHash` was signed by one of the wallet owners.

4. The paymaster participates in validation / gas sponsorship.
Because `paymasterAndData` is present, the EntryPoint also uses the paymaster logic for this op. At a high level, that means the paymaster is involved in approving and/or covering the gas flow for the operation instead of relying only on the wallet’s own deposit.

5. After validation succeeds, the EntryPoint executes the wallet call.
The `callData` in the `UserOperation` is a call to the smart wallet’s:

`executeBatch(...)` (e.g. `Call[]` on the reference `SimpleAccount`, or `address[]` / `uint256[]` / `bytes[]` on other wallets)

The smart contract wallet executes the first batched call: `approve`.
The first inner call goes to the token contract and does:

`approve(swapContract, amount)`

This gives the swap contract permission to pull the input tokens from the wallet.

The smart contract wallet executes the second batched call: `swap`.
The second inner call goes to the swap contract at 0x98... and performs the actual swap/conversion along a path.
The batch is atomic.
Since the wallet executes both calls in sequence and reverts on failure, the whole thing is all-or-nothing:
if `approve` fails, nothing happens
if `swap` fails, the whole operation reverts, including the `approve` effect

Gas is settled through EntryPoint, and the bundler payout goes to the `beneficiary`, the address that receives the gas compensation from EntryPoint at the end of `handleOps(...)`. That is typically a bundler payout address.

So the simplest end-to-end story is:

A bundler submits an ERC-4337 UserOperation to EntryPoint.
EntryPoint verifies the smart wallet signature and processes the paymaster data.
EntryPoint then tells the Etherspot smart wallet to run executeBatch(...).
The wallet first approves the swap contract to spend tokens, then calls the swap contract to execute the swap.
Finally, EntryPoint settles gas and pays the bundler’s beneficiary address.
