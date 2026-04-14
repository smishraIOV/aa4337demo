# Hands on with ERC-4337

**This repo’s local Foundry stack targets EntryPoint v0.8** at `0x4337084d9e255ff0702461cf8895ce9e3b5ff108` (see [account-abstraction v0.8.0](https://github.com/eth-infinitism/account-abstraction/releases/tag/v0.8.0) and [Etherscan](https://etherscan.io/address/0x4337084d9e255ff0702461cf8895ce9e3b5ff108)).


## Local dev (Anvil + v0.8)

Integration test — test/AAV08Flow.t.sol: deploys EntryPoint, SimpleAccountFactory, TestPaymasterAcceptAll, creates a SimpleAccount via entryPoint.senderCreator() prank, builds a v0.8 PackedUserOperation with paymasterAndData, signs getUserOpHash, calls handleOps, and checks beneficiary + token state.

```
forge test -vv
```

Suggested order for a real bundler
1. `./scripts/run-anvil.sh`
2. `./scripts/deploy-entrypoint-anvil.sh` (needs Node + Yarn; first run installs deps in the submodule.)
 — uses `yarn deploy --network dev` in `lib/account-abstraction` (deterministic address for tooling). 
3. Bundler: Install rundler from alchemyplatform/rundler.
`./scripts/run-rundler.sh` → then `eth_sendUserOperation` against the HTTP port Rundler binds.
 — needs [Rundler](https://github.com/alchemyplatform/rundler) installed; uses [bundler/aa4337-anvil.toml](bundler/aa4337-anvil.toml) and `ENABLED_ENTRY_POINTS=v0.8`. |

Reference `SimpleAccount` uses **`executeBatch(Call[])`** with `Call { target, value, data }` (same batching idea as separate `dest` / `value` / `func` arrays in the narrative below).
- so far, we don’t have a client example (TypeScript/viem) that submits UserOps to Rundler (via the bundler's JSON RPC , `eth_sendUserOperation`, which the bundler will hold in a UserOps mempool, run simulations and then send a `handleOps` tx to the Entrypoint).

However, this is the same flow used in the integration test - but one without a bundler. The test contract calls handleops on the entrypoint, without a json rpc eth_sendUserOperation.

```@solidity
    function test_handleOps_executeBatch_approveAndSwap_withPaymaster() public {
        BaseAccount.Call[] memory calls = new BaseAccount.Call[](2);
        calls[0] = BaseAccount.Call({
            target: address(token),
            value: 0,
            data: abi.encodeWithSelector(IERC20.approve.selector, address(swap), uint256(1 ether))
        });
        calls[1] = BaseAccount.Call({
            target: address(swap),
            value: 0,
            data: abi.encodeWithSelector(MockSwap.swapExactIn.selector, uint256(1 ether))
        });
        bytes memory callData = abi.encodeCall(BaseAccount.executeBatch, (calls));

```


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
