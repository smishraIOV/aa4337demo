/**
 * Replays the forge test/AAV08Flow.t.sol flow via Rundler: approve paymaster (ERC-20 gas compensation),
 * approve swap, swapExactIn, then paymaster postOp pulls MTK.
 *
 * Prereqs: Anvil, deploy-entrypoint-anvil (factory + EntryPoint), DeployAnvilDemo.s.sol, Rundler on BUNDLER_RPC.
 * Env: see readme "Local dev with anvil (Rundler demo)".
 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  concat,
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  maxUint256,
  numberToHex,
  pad,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { defineChain } from "viem";

const __dirname = dirname(fileURLToPath(import.meta.url));

const NODE_HTTP = process.env.NODE_HTTP ?? "http://127.0.0.1:8545";
const BUNDLER_RPC = process.env.BUNDLER_RPC ?? "http://127.0.0.1:3000";
const ENTRY_POINT =
  (process.env.ENTRY_POINT ?? "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108");
const SIMPLE_ACCOUNT_FACTORY =
  process.env.SIMPLE_ACCOUNT_FACTORY ?? "0x13E9ed32155810FDbd067D4522C492D6f68E5944";

/** Matches test/AAV08Flow.t.sol ownerKey = 0xA11CE (padded to 32-byte hex). */
const DEMO_OWNER_PRIVATE_KEY =
  process.env.DEMO_OWNER_PRIVATE_KEY ??
  "0x00000000000000000000000000000000000000000000000000000000000a11ce";

/** Funds mint + optional extras (default: Anvil account #0). */
const DEPLOYER_PRIVATE_KEY =
  process.env.DEPLOYER_PRIVATE_KEY ??
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

const chain = defineChain({
  id: 31337,
  name: "anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [NODE_HTTP] } },
});

const publicClient = createPublicClient({ chain, transport: http(NODE_HTTP) });
const deployer = createWalletClient({
  chain,
  transport: http(NODE_HTTP),
  account: privateKeyToAccount(DEPLOYER_PRIVATE_KEY),
});

function packUint128128(high, low) {
  const h = BigInt(high);
  const l = BigInt(low);
  return pad(numberToHex((h << 128n) | l, { size: 32 }));
}

function paymasterStatic(pm, validationGas, postOpGas) {
  return concat([
    pm,
    pad(numberToHex(validationGas, { size: 16 })),
    pad(numberToHex(postOpGas, { size: 16 })),
  ]);
}

async function bundlerRpc(method, params) {
  const res = await fetch(BUNDLER_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}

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

const erc20Abi = [
  {
    name: "mint",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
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

const executeBatchAbi = [
  {
    name: "executeBatch",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "calls",
        type: "tuple[]",
        components: [
          { name: "target", type: "address" },
          { name: "value", type: "uint256" },
          { name: "data", type: "bytes" },
        ],
      },
    ],
    outputs: [],
  },
];

const entryPointAbi = [
  {
    name: "getNonce",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "sender", type: "address" },
      { name: "key", type: "uint192" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    name: "getUserOpHash",
    type: "function",
    stateMutability: "view",
    inputs: [
      {
        name: "userOp",
        type: "tuple",
        components: [
          { name: "sender", type: "address" },
          { name: "nonce", type: "uint256" },
          { name: "initCode", type: "bytes" },
          { name: "callData", type: "bytes" },
          { name: "accountGasLimits", type: "bytes32" },
          { name: "preVerificationGas", type: "uint256" },
          { name: "gasFees", type: "bytes32" },
          { name: "paymasterAndData", type: "bytes" },
          { name: "signature", type: "bytes" },
        ],
      },
    ],
    outputs: [{ type: "bytes32" }],
  },
];

function loadDemoAddresses() {
  const fromEnv = process.env.DEMO_ADDRESSES_JSON;
  const p =
    fromEnv ?? join(__dirname, "..", "cache", "anvil-demo-addresses.json");
  if (!existsSync(p)) {
    throw new Error(
      `Missing ${p}. Run: forge script script/DeployAnvilDemo.s.sol:DeployAnvilDemo --rpc-url ${NODE_HTTP} --broadcast`,
    );
  }
  return JSON.parse(readFileSync(p, "utf8"));
}

async function main() {
  const owner = privateKeyToAccount(DEMO_OWNER_PRIVATE_KEY);
  const salt = 0n;
  const demo = loadDemoAddresses();
  const token = demo.token;
  const swap = demo.swap;
  const paymaster = demo.paymaster;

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

  const erc20ApproveAbi = [
    {
      name: "approve",
      type: "function",
      stateMutability: "nonpayable",
      inputs: [
        { name: "spender", type: "address" },
        { name: "amount", type: "uint256" },
      ],
      outputs: [{ type: "bool" }],
    },
  ];

  const approvePaymasterData = encodeFunctionData({
    abi: erc20ApproveAbi,
    functionName: "approve",
    args: [paymaster, maxUint256],
  });

  const approveSwapData = encodeFunctionData({
    abi: erc20ApproveAbi,
    functionName: "approve",
    args: [swap, parseEther("1")],
  });

  const swapData = encodeFunctionData({
    abi: [
      {
        name: "swapExactIn",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [{ name: "amount", type: "uint256" }],
        outputs: [],
      },
    ],
    functionName: "swapExactIn",
    args: [parseEther("1")],
  });

  const callData = encodeFunctionData({
    abi: executeBatchAbi,
    functionName: "executeBatch",
    args: [
      [
        { target: token, value: 0n, data: approvePaymasterData },
        { target: token, value: 0n, data: approveSwapData },
        { target: swap, value: 0n, data: swapData },
      ],
    ],
  });

  const nonce = await publicClient.readContract({
    address: ENTRY_POINT,
    abi: entryPointAbi,
    functionName: "getNonce",
    args: [sender, 0n],
  });

  const stubSig = pad("0x", { size: 65 });

  /** @type {Record<string, string>} */
  let rpcUserOp = {
    sender,
    nonce: numberToHex(nonce),
    callData,
    callGasLimit: numberToHex(2_000_000n),
    verificationGasLimit: numberToHex(800_000n),
    preVerificationGas: numberToHex(250_000n),
    maxFeePerGas: numberToHex(100n * 10n ** 9n),
    maxPriorityFeePerGas: numberToHex(1n * 10n ** 9n),
    paymaster,
    paymasterData: "0x",
    paymasterVerificationGasLimit: numberToHex(400_000n),
    paymasterPostOpGasLimit: numberToHex(150_000n),
    signature: stubSig,
  };

  if (initCode !== "0x") {
    rpcUserOp.factory = SIMPLE_ACCOUNT_FACTORY;
    rpcUserOp.factoryData = factoryData;
  }

  let estimated;
  try {
    estimated = await bundlerRpc("eth_estimateUserOperationGas", [
      rpcUserOp,
      ENTRY_POINT,
    ]);
  } catch (e) {
    console.error("eth_estimateUserOperationGas failed (try higher stub limits or --unsafe on Rundler):", e);
    throw e;
  }

  console.log("eth_estimateUserOperationGas", estimated);

  rpcUserOp = {
    ...rpcUserOp,
    ...(estimated.preVerificationGas && {
      preVerificationGas: estimated.preVerificationGas,
    }),
    ...(estimated.verificationGasLimit && {
      verificationGasLimit: estimated.verificationGasLimit,
    }),
    ...(estimated.callGasLimit && { callGasLimit: estimated.callGasLimit }),
    ...(estimated.maxFeePerGas && { maxFeePerGas: estimated.maxFeePerGas }),
    ...(estimated.maxPriorityFeePerGas && {
      maxPriorityFeePerGas: estimated.maxPriorityFeePerGas,
    }),
    ...(estimated.paymasterVerificationGasLimit && {
      paymasterVerificationGasLimit: estimated.paymasterVerificationGasLimit,
    }),
  };

  const vGas = BigInt(rpcUserOp.verificationGasLimit);
  const cGas = BigInt(rpcUserOp.callGasLimit);
  const pvg = BigInt(rpcUserOp.preVerificationGas);
  const maxPrio = BigInt(rpcUserOp.maxPriorityFeePerGas);
  const maxFee = BigInt(rpcUserOp.maxFeePerGas);
  const pmValGas = BigInt(rpcUserOp.paymasterVerificationGasLimit);
  const pmPostGas = BigInt(rpcUserOp.paymasterPostOpGasLimit);

  const accountGasLimits = packUint128128(vGas, cGas);
  const gasFees = packUint128128(maxPrio, maxFee);
  const paymasterAndData = paymasterStatic(paymaster, pmValGas, pmPostGas);

  const packedUserOp = {
    sender,
    nonce,
    initCode,
    callData,
    accountGasLimits,
    preVerificationGas: pvg,
    gasFees,
    paymasterAndData,
    signature: "0x",
  };

  const userOpHash = await publicClient.readContract({
    address: ENTRY_POINT,
    abi: entryPointAbi,
    functionName: "getUserOpHash",
    args: [packedUserOp],
  });

  if (!owner.sign) throw new Error("Account missing sign(); upgrade viem or use a LocalAccount");
  const rawSig = await owner.sign({ hash: userOpHash });
  rpcUserOp.signature = rawSig;

  const hash = await bundlerRpc("eth_sendUserOperation", [rpcUserOp, ENTRY_POINT]);
  console.log("eth_sendUserOperation userOpHash", hash);

  for (let i = 0; i < 60; i++) {
    const receipt = await bundlerRpc("eth_getUserOperationReceipt", [hash]);
    if (receipt) {
      console.log("Receipt", { success: receipt.success, txHash: receipt.receipt?.transactionHash });
      const allowance = await publicClient.readContract({
        address: token,
        abi: [
          {
            name: "allowance",
            type: "function",
            stateMutability: "view",
            inputs: [
              { name: "owner", type: "address" },
              { name: "spender", type: "address" },
            ],
            outputs: [{ type: "uint256" }],
          },
        ],
        functionName: "allowance",
        args: [sender, swap],
      });
      console.log("token.allowance(sender, swap)", String(allowance));
      const pmBal = await publicClient.readContract({
        address: token,
        abi: [
          {
            name: "balanceOf",
            type: "function",
            stateMutability: "view",
            inputs: [{ name: "account", type: "address" }],
            outputs: [{ type: "uint256" }],
          },
        ],
        functionName: "balanceOf",
        args: [paymaster],
      });
      const senderBal = await publicClient.readContract({
        address: token,
        abi: [
          {
            name: "balanceOf",
            type: "function",
            stateMutability: "view",
            inputs: [{ name: "account", type: "address" }],
            outputs: [{ type: "uint256" }],
          },
        ],
        functionName: "balanceOf",
        args: [sender],
      });
      console.log("token.balanceOf(paymaster) after (ERC-20 compensation)", String(pmBal));
      console.log("token.balanceOf(sender) after", String(senderBal));
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Timeout waiting for eth_getUserOperationReceipt");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
