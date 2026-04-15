# Hands on with ERC-4337

**This repo’s local Foundry stack targets EntryPoint v0.8** at `0x4337084d9e255ff0702461cf8895ce9e3b5ff108` (see [account-abstraction v0.8.0](https://github.com/eth-infinitism/account-abstraction/releases/tag/v0.8.0) and [Etherscan](https://etherscan.io/address/0x4337084d9e255ff0702461cf8895ce9e3b5ff108)).


There are two demos for the same (approve/swap batch call + gas sponsorship by a paymaster) flow. The first flow just uses solidity (forge test) while the second uses a bundler (using Rundler).

## Local dev: Forge test
See [solidityTestWalkthru.md](solidityTestWalkthru.md).

Integration test — test/AAV08Flow.t.sol: deploys EntryPoint, SimpleAccountFactory, `TokenCompensatingPaymaster` (ETH prefund + ERC-20 pull in `postOp`), creates a SimpleAccount via `entryPoint.senderCreator()` prank, builds a v0.8 `PackedUserOperation` with `paymasterAndData`, signs `getUserOpHash`, calls `handleOps`, and checks beneficiary ETH, swap allowance, and token flows between account and paymaster.

```
forge test -vv
```

## Local dev: Anvil + Rundler

To run the same approve/swap flow as `AAV08Flow.t.sol` through a real bundler (Rundler) on Anvil, follow [handsOnBundler.md](handsOnBundler.md). Rundler is a **git submodule** at `vendor/rundler`; build it with `./scripts/bootstrap-vendor-rundler.sh` (no global `PATH` changes required to run `./scripts/run-rundler.sh`).

Anvil is run with the **Cancun** hardfork because EntryPoint **v0.8** relies on **EIP-1153** transient storage (`TSTORE` / `TLOAD`), which Cancun adds; older forks do not provide those opcodes. [`scripts/run-anvil.sh`](scripts/run-anvil.sh) passes `--hardfork cancun`, matching [`foundry.toml`](foundry.toml) `evm_version = "cancun"`.


## The high-level chain for transaction flow
This is for the example from rootstock (shared on slack)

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
