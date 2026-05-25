import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { encodeFunctionData, maxUint256, parseEther } from "viem";
import { ENTRY_POINT, NODE_HTTP, REPO_ROOT, publicClient } from "./config.mjs";

export const erc20Abi = [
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

export const executeBatchAbi = [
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

export const entryPointAbi = [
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

export function loadDemoAddresses() {
  const fromEnv = process.env.DEMO_ADDRESSES_JSON;
  const candidates = fromEnv
    ? [fromEnv]
    : [
        join(REPO_ROOT, "cache", "demo-addresses.json"),
        join(REPO_ROOT, "cache", "anvil-demo-addresses.json"),
      ];
  const p = candidates.find((path) => existsSync(path));
  if (!p) {
    throw new Error(
      `Missing demo addresses json (tried: ${candidates.join(", ")}). Run: ./scripts/deploy-demo.sh`,
    );
  }
  return JSON.parse(readFileSync(p, "utf8"));
}

export function buildApproveSwapBatchCallData({ token, swap, paymaster }) {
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

  return encodeFunctionData({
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
}

export async function getEntryPointNonce(sender) {
  return publicClient.readContract({
    address: ENTRY_POINT,
    abi: entryPointAbi,
    functionName: "getNonce",
    args: [sender, 0n],
  });
}

export async function logTokenBalances({ token, sender, swap, paymaster }) {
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

  const balanceOfAbi = [
    {
      name: "balanceOf",
      type: "function",
      stateMutability: "view",
      inputs: [{ name: "account", type: "address" }],
      outputs: [{ type: "uint256" }],
    },
  ];

  const pmBal = await publicClient.readContract({
    address: token,
    abi: balanceOfAbi,
    functionName: "balanceOf",
    args: [paymaster],
  });
  const senderBal = await publicClient.readContract({
    address: token,
    abi: balanceOfAbi,
    functionName: "balanceOf",
    args: [sender],
  });
  console.log("token.balanceOf(paymaster) after (ERC-20 compensation)", String(pmBal));
  console.log("token.balanceOf(sender) after", String(senderBal));
}
