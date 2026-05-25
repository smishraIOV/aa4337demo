import { execFileSync } from "node:child_process";
import { concat, getAddress, parseEther } from "viem";
import {
  DEMO_OWNER_PRIVATE_KEY,
  deployer,
  NODE_HTTP,
  owner,
  publicClient,
} from "./config.mjs";

function cast(args) {
  return execFileSync("cast", args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

/** op-rsk needs network gas; Anvil is fine without explicit fees. */
function delegationGasArgs(rpcUrl) {
  if (process.env.DELEGATION_USE_NETWORK_GAS === "0") return [];
  try {
    const gp = BigInt(cast(["gas-price", "--rpc-url", rpcUrl]));
    const maxFee = (gp * 11n) / 10n;
    return [
      "--priority-gas-price",
      gp.toString(),
      "--gas-price",
      maxFee.toString(),
    ];
  } catch {
    return [];
  }
}

async function assertNoPendingTxs(sender) {
  const latest = await publicClient.getTransactionCount({
    address: sender,
    blockTag: "latest",
  });
  const pending = await publicClient.getTransactionCount({
    address: sender,
    blockTag: "pending",
  });
  if (pending > latest) {
    throw new Error(
      `EOA ${sender} has pending txs (latest=${latest}, pending=${pending}). ` +
        "Cancel with a bumped simple self-send before setting 7702 delegation.",
    );
  }
}

/**
 * Set EIP-7702 delegation via type-4 tx (cast send --auth).
 * Matches the verified op-rsk / Anvil pattern; sender must sign with DEMO_OWNER_PRIVATE_KEY.
 */
export async function ensure7702Delegation(sender, delegate) {
  sender = getAddress(sender);
  delegate = getAddress(delegate);
  if (getAddress(owner.address) !== sender) {
    throw new Error(
      `Delegation signer must match sender EOA (${sender}); config owner is ${owner.address}.`,
    );
  }

  const code = (await publicClient.getBytecode({ address: sender })) ?? "0x";
  const expectedPrefix = concat(["0xef0100", delegate]);
  if (code.toLowerCase() === expectedPrefix.toLowerCase()) {
    console.log("7702 delegation already set on", sender);
    return;
  }

  await assertNoPendingTxs(sender);

  const balance = await publicClient.getBalance({ address: sender });
  if (balance < parseEther("0.01")) {
    const fundHash = await deployer.sendTransaction({
      to: sender,
      value: parseEther("0.1"),
    });
    await publicClient.waitForTransactionReceipt({ hash: fundHash });
    console.log("Funded EOA for delegation gas", sender);
  }

  const gasLimit = process.env.DELEGATION_GAS_LIMIT ?? "100000";
  console.log("Setting 7702 delegation:", sender, "->", delegate);

  const args = [
    "send",
    sender,
    "--value",
    "0",
    "--auth",
    delegate,
    "--private-key",
    DEMO_OWNER_PRIVATE_KEY,
    "--rpc-url",
    NODE_HTTP,
    "--gas-limit",
    gasLimit,
    ...delegationGasArgs(NODE_HTTP),
    "--async",
  ];

  let hash;
  try {
    hash = cast(args);
  } catch (err) {
    const msg = err.stderr?.toString() || err.message || String(err);
    throw new Error(`cast delegation failed: ${msg}`);
  }

  console.log("Delegation tx submitted", hash);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error(`7702 delegation tx reverted: ${hash}`);
  }

  const after = (await publicClient.getBytecode({ address: sender })) ?? "0x";
  if (after.toLowerCase() !== expectedPrefix.toLowerCase()) {
    throw new Error(
      `7702 delegation tx ${hash} mined but eth_getCode on ${sender} is ${after}; expected ${expectedPrefix}.`,
    );
  }
  console.log("Delegation tx", hash);
}

/** Clear delegation (EOA code → empty) via type-4 auth to the zero address. */
export async function clear7702Delegation(sender) {
  sender = getAddress(sender);
  if (getAddress(owner.address) !== sender) {
    throw new Error(`Clear must be signed by demo owner EOA ${owner.address}.`);
  }
  const code = (await publicClient.getBytecode({ address: sender })) ?? "0x";
  if (!code || code === "0x") {
    console.log("No 7702 delegation on", sender);
    return;
  }
  await assertNoPendingTxs(sender);
  const zero = getAddress("0x0000000000000000000000000000000000000000");
  const gasLimit = process.env.DELEGATION_GAS_LIMIT ?? "100000";
  console.log("Clearing 7702 delegation on", sender);
  const args = [
    "send",
    sender,
    "--value",
    "0",
    "--auth",
    zero,
    "--private-key",
    DEMO_OWNER_PRIVATE_KEY,
    "--rpc-url",
    NODE_HTTP,
    "--gas-limit",
    gasLimit,
    ...delegationGasArgs(NODE_HTTP),
    "--async",
  ];
  const hash = cast(args);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error(`7702 clear tx reverted: ${hash}`);
  }
  const after = (await publicClient.getBytecode({ address: sender })) ?? "0x";
  if (after !== "0x") {
    throw new Error(`7702 clear tx ${hash} mined but code is still ${after}`);
  }
  console.log("Delegation cleared", hash);
}
