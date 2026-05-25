/**
 * EIP-7702 variant of send-rundler-demo.mjs: EOA sender delegates to Simple7702Account,
 * then submits the same approve/swap/paymaster batch via Rundler.
 *
 * Prereqs: Anvil (Prague), deploy-entrypoint-anvil, DeployAnvilDemo (simple7702Delegate), Rundler.
 * Delegation is set on-chain first (type-4 tx); UserOps omit factory/initCode once delegated.
 */
import { getAddress, numberToHex, parseEther } from "viem";
import { ensure7702Delegation } from "./lib/7702.mjs";
import { owner, deployer, publicClient, MAX_FEE_PER_GAS, MAX_PRIORITY_FEE_PER_GAS } from "./lib/config.mjs";
import {
  buildApproveSwapBatchCallData,
  erc20Abi,
  getEntryPointNonce,
  loadDemoAddresses,
  logTokenBalances,
} from "./lib/demo.mjs";
import { submitUserOp } from "./lib/rundler.mjs";

async function main() {
  const demo = loadDemoAddresses();
  const delegate =
    process.env.SIMPLE7702_DELEGATE ?? demo.simple7702Delegate;
  if (!delegate) {
    throw new Error("No simple7702Delegate in json or SIMPLE7702_DELEGATE env");
  }

  const sender = getAddress(owner.address);
  const { token, swap, paymaster } = demo;

  console.log("7702 + Rundler demo");
  console.log("  sender (EOA):", sender);
  console.log("  delegate:", getAddress(delegate));

  await ensure7702Delegation(sender, getAddress(delegate));

  const mintHash = await deployer.writeContract({
    address: token,
    abi: erc20Abi,
    functionName: "mint",
    args: [sender, parseEther("100")],
  });
  await publicClient.waitForTransactionReceipt({ hash: mintHash });
  console.log("Minted 100 MTK to", sender);

  const callData = buildApproveSwapBatchCallData({ token, swap, paymaster });
  const nonce = await getEntryPointNonce(sender);

  /** Once delegated, omit factory/initCode (Rundler precheck rejects nonempty initCode). */
  const rpcUserOp = {
    sender,
    nonce: numberToHex(nonce),
    callData,
    callGasLimit: numberToHex(2_000_000n),
    verificationGasLimit: numberToHex(800_000n),
    preVerificationGas: numberToHex(250_000n),
    maxFeePerGas: numberToHex(MAX_FEE_PER_GAS),
    maxPriorityFeePerGas: numberToHex(MAX_PRIORITY_FEE_PER_GAS),
    paymaster: getAddress(paymaster),
    paymasterData: "0x",
    paymasterVerificationGasLimit: numberToHex(400_000n),
    paymasterPostOpGasLimit: numberToHex(150_000n),
    signature: "0x",
  };

  const receipt = await submitUserOp(rpcUserOp, owner);
  console.log("Receipt", {
    success: receipt.success,
    txHash: receipt.receipt?.transactionHash,
  });
  await logTokenBalances({ token, sender, swap, paymaster });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
