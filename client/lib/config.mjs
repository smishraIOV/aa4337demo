import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { defineChain } from "viem";
import { loadRepoEnv } from "./env.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(__dirname, "..", "..");

loadRepoEnv(REPO_ROOT);

export const NODE_HTTP = process.env.NODE_HTTP ?? "http://127.0.0.1:8545";
export const BUNDLER_RPC = process.env.BUNDLER_RPC ?? "http://127.0.0.1:3000";
export const CHAIN_ID = Number(process.env.CHAIN_ID ?? "31337");
export const ENTRY_POINT_VERSION = process.env.ENTRY_POINT_VERSION ?? "0.8";
export const ENTRY_POINT =
  process.env.ENTRY_POINT ?? "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108";
export const SIMPLE_ACCOUNT_FACTORY =
  process.env.SIMPLE_ACCOUNT_FACTORY ??
  "0x13E9ed32155810FDbd067D4522C492D6f68E5944";
export const DEMO_OWNER_PRIVATE_KEY =
  process.env.DEMO_OWNER_PRIVATE_KEY ??
  "0x00000000000000000000000000000000000000000000000000000000000a11ce";
export const DEPLOYER_PRIVATE_KEY =
  process.env.DEPLOYER_PRIVATE_KEY ??
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

/** EntryPoint deposit at deploy (`PAYMASTER_DEPOSIT_WEI` in deploy-demo.sh). Max 0.2 ETH. */
export const PAYMASTER_DEPOSIT_WEI = BigInt(
  process.env.PAYMASTER_DEPOSIT_WEI ?? "200000000000000000",
);

/**
 * UserOp max fees. Rundler requires paymaster EntryPoint deposit >=
 * (preVerification + verification + call + paymasterVerification + paymasterPostOp) * maxFeePerGas.
 * At ~3.6M gas, 56 gwei max fee ≈ 0.2 ETH prefund (matches default deposit cap).
 */
// ~3.6M demo gas limits × 55 gwei = 0.198 ETH prefund (< 0.2 ETH deposit cap)
export const MAX_FEE_PER_GAS = BigInt(process.env.MAX_FEE_PER_GAS ?? "55000000000");
export const MAX_PRIORITY_FEE_PER_GAS = BigInt(
  process.env.MAX_PRIORITY_FEE_PER_GAS ?? "1000000000",
);

export const chain = defineChain({
  id: CHAIN_ID,
  name: process.env.CHAIN_NAME ?? "local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [NODE_HTTP] } },
});

export const publicClient = createPublicClient({
  chain,
  transport: http(NODE_HTTP),
});

export const owner = privateKeyToAccount(DEMO_OWNER_PRIVATE_KEY);

export const ownerWallet = createWalletClient({
  chain,
  transport: http(NODE_HTTP),
  account: owner,
});

export const deployer = createWalletClient({
  chain,
  transport: http(NODE_HTTP),
  account: privateKeyToAccount(DEPLOYER_PRIVATE_KEY),
});
