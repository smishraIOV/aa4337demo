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
  getAddress,
  http,
  maxUint256,
  numberToHex,
  parseEther,
  recoverAddress,
} from "viem";
import { getUserOperationHash } from "viem/account-abstraction";
import { privateKeyToAccount } from "viem/accounts";
import { defineChain } from "viem";

const __dirname = dirname(fileURLToPath(import.meta.url));

const NODE_HTTP = process.env.NODE_HTTP ?? "http://127.0.0.1:8545";
const BUNDLER_RPC = process.env.BUNDLER_RPC ?? "http://127.0.0.1:3000";
/** Must match `ENABLED_ENTRY_POINTS` / Anvil deploy (aa4337 uses EP v0.8). */
const ENTRY_POINT_VERSION = "0.8";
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

function u256(x) {
  return typeof x === "bigint" ? x : BigInt(x);
}

/**
 * Hash for signing: same path as viem / EntryPoint v0.8 EIP-712 (`PackedUserOperation`), including
 * `factory`/`factoryData` → `initCode` exactly as `toPackedUserOperation` + `getInitCode` do.
 * Manual ABI tuples can disagree with Rundler's alloy packing and yield `-32507`.
 */
function userOpHashFromRpc(rpcUserOp) {
  const entryPointAddress = getAddress(ENTRY_POINT);
  const userOperation = {
    sender: getAddress(rpcUserOp.sender),
    nonce: u256(rpcUserOp.nonce),
    callData: rpcUserOp.callData,
    callGasLimit: u256(rpcUserOp.callGasLimit),
    verificationGasLimit: u256(rpcUserOp.verificationGasLimit),
    preVerificationGas: u256(rpcUserOp.preVerificationGas),
    maxFeePerGas: u256(rpcUserOp.maxFeePerGas),
    maxPriorityFeePerGas: u256(rpcUserOp.maxPriorityFeePerGas),
    signature: rpcUserOp.signature ?? "0x",
    ...(rpcUserOp.factory != null && rpcUserOp.factory !== ""
      ? {
          factory: getAddress(rpcUserOp.factory),
          factoryData: rpcUserOp.factoryData ?? "0x",
        }
      : {}),
    ...(rpcUserOp.paymaster != null && rpcUserOp.paymaster !== ""
      ? {
          paymaster: getAddress(rpcUserOp.paymaster),
          paymasterData: rpcUserOp.paymasterData ?? "0x",
          paymasterVerificationGasLimit: u256(rpcUserOp.paymasterVerificationGasLimit),
          paymasterPostOpGasLimit: u256(rpcUserOp.paymasterPostOpGasLimit),
        }
      : {}),
  };
  return getUserOperationHash({
    chainId: chain.id,
    entryPointAddress,
    entryPointVersion: ENTRY_POINT_VERSION,
    userOperation,
  });
}

function bundlerUnreachableHint(err) {
  const cause = err?.cause;
  if (cause?.code === "ECONNREFUSED") {
    return (
      `Cannot reach bundler at ${BUNDLER_RPC} (${cause.message}). ` +
      `In another terminal, from the repo root, start Rundler: ./scripts/run-rundler.sh ` +
      `then run this demo again (or set BUNDLER_RPC if your bundler listens elsewhere).`
    );
  }
  return null;
}

async function bundlerRpc(method, params) {
  let res;
  try {
    res = await fetch(BUNDLER_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  } catch (err) {
    const hint = bundlerUnreachableHint(err);
    if (hint) throw new Error(`${method}: ${hint}`);
    throw err;
  }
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

  /** @type {Record<string, string>} */
  let rpcUserOp = {
    sender: getAddress(sender),
    nonce: numberToHex(nonce),
    callData,
    callGasLimit: numberToHex(2_000_000n),
    verificationGasLimit: numberToHex(800_000n),
    preVerificationGas: numberToHex(250_000n),
    maxFeePerGas: numberToHex(100n * 10n ** 9n),
    maxPriorityFeePerGas: numberToHex(1n * 10n ** 9n),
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

  // Stub signature `0x` makes `validateUserOp` / ECDSA revert (AA23). Sign at stub gas, then re-sign if the
  // digest changes after `eth_estimateUserOperationGas`.
  let hashForEstimate = userOpHashFromRpc(rpcUserOp);
  if (!owner.sign) throw new Error("Account missing sign(); upgrade viem or use a LocalAccount");
  rpcUserOp.signature = await owner.sign({ hash: hashForEstimate });

  let estimated;
  try {
    estimated = await bundlerRpc("eth_estimateUserOperationGas", [
      rpcUserOp,
      ENTRY_POINT,
    ]);
  } catch (e) {
    console.error(
      "eth_estimateUserOperationGas failed (if the bundler is up, try higher stub limits or --unsafe on Rundler):",
      e
    );
    throw e;
  }

  console.log("eth_estimateUserOperationGas", estimated);

  rpcUserOp = {
    ...rpcUserOp,
    ...(estimated.preVerificationGas != null && {
      preVerificationGas: estimated.preVerificationGas,
    }),
    ...(estimated.verificationGasLimit != null && {
      verificationGasLimit: estimated.verificationGasLimit,
    }),
    ...(estimated.callGasLimit != null && { callGasLimit: estimated.callGasLimit }),
    ...(estimated.maxFeePerGas != null && { maxFeePerGas: estimated.maxFeePerGas }),
    ...(estimated.maxPriorityFeePerGas != null && {
      maxPriorityFeePerGas: estimated.maxPriorityFeePerGas,
    }),
    ...(estimated.paymasterVerificationGasLimit != null && {
      paymasterVerificationGasLimit: estimated.paymasterVerificationGasLimit,
    }),
    ...(estimated.paymasterPostOpGasLimit != null && {
      paymasterPostOpGasLimit: estimated.paymasterPostOpGasLimit,
    }),
  };

  const userOpHash = userOpHashFromRpc(rpcUserOp);

  if (userOpHash !== hashForEstimate) {
    if (!owner.sign) throw new Error("Account missing sign(); upgrade viem or use a LocalAccount");
    rpcUserOp.signature = await owner.sign({ hash: userOpHash });
  }

  const recovered = await recoverAddress({ hash: userOpHash, signature: rpcUserOp.signature });
  if (getAddress(recovered) !== getAddress(owner.address)) {
    throw new Error(
      `Signature does not match owner after user op hash: recovered ${recovered}, owner ${owner.address}. ` +
        `Bundler would reject this as invalid account signature (-32507).`,
    );
  }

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
