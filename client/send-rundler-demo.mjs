/**
 * Replays the forge test/AAV08Flow.t.sol flow via Rundler: approve paymaster (ERC-20 gas compensation),
 * approve swap, swapExactIn, then paymaster postOp pulls MTK.
 *
 * Prereqs: Anvil, deploy-entrypoint-anvil (factory + EntryPoint), DeployAnvilDemo.s.sol, Rundler on BUNDLER_RPC.
 * Env: see readme.md → "Anvil + Rundler".
 */
import { concat, encodeFunctionData, getAddress, numberToHex, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  DEMO_OWNER_PRIVATE_KEY,
  ENTRY_POINT,
  MAX_FEE_PER_GAS,
  MAX_PRIORITY_FEE_PER_GAS,
  SIMPLE_ACCOUNT_FACTORY,
  deployer,
  publicClient,
} from "./lib/config.mjs";
import {
  buildApproveSwapBatchCallData,
  erc20Abi,
  getEntryPointNonce,
  loadDemoAddresses,
  logTokenBalances,
} from "./lib/demo.mjs";
import { submitUserOp } from "./lib/rundler.mjs";

const factoryAbi = [
  {
    name: "getAddress",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "salt", type: "uint256" },
    ],
    outputs: [{ type: "address" }],
  },
];

const factoryAbiCreate = [
  ...factoryAbi,
  {
    name: "createAccount",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "owner", type: "address" },
      { name: "salt", type: "uint256" },
    ],
    outputs: [{ name: "ret", type: "address" }],
  },
];

async function main() {
  const owner = privateKeyToAccount(DEMO_OWNER_PRIVATE_KEY);
  const salt = 0n;
  const demo = loadDemoAddresses();
  const { token, swap, paymaster } = demo;

  const factoryCode = await publicClient.getBytecode({
    address: SIMPLE_ACCOUNT_FACTORY,
  });
  if (!factoryCode || factoryCode === "0x") {
    throw new Error(
      `No code at SIMPLE_ACCOUNT_FACTORY ${SIMPLE_ACCOUNT_FACTORY}. Run ./scripts/deploy-entrypoint-anvil.sh first.`,
    );
  }

  const sender = await publicClient.readContract({
    address: SIMPLE_ACCOUNT_FACTORY,
    abi: factoryAbi,
    functionName: "getAddress",
    args: [owner.address, salt],
  });

  const existing = await publicClient.getBytecode({ address: sender });
  if (!existing || existing === "0x") {
    console.log("Counterfactual sender", sender, "(will be created via initCode)");
  } else {
    console.log("Sender already deployed", sender);
  }

  const mintHash = await deployer.writeContract({
    address: token,
    abi: erc20Abi,
    functionName: "mint",
    args: [sender, parseEther("100")],
  });
  await publicClient.waitForTransactionReceipt({ hash: mintHash });
  console.log("Minted 100 MTK to", sender);

  const factoryData = encodeFunctionData({
    abi: factoryAbiCreate,
    functionName: "createAccount",
    args: [owner.address, salt],
  });

  const initCode =
    !existing || existing === "0x"
      ? concat([SIMPLE_ACCOUNT_FACTORY, factoryData])
      : "0x";

  const callData = buildApproveSwapBatchCallData({ token, swap, paymaster });
  const nonce = await getEntryPointNonce(sender);

  /** @type {Record<string, string>} */
  let rpcUserOp = {
    sender: getAddress(sender),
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

  if (initCode !== "0x") {
    rpcUserOp.factory = getAddress(SIMPLE_ACCOUNT_FACTORY);
    rpcUserOp.factoryData = factoryData;
  }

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
