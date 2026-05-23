import { getAddress, recoverAddress } from "viem";
import { getUserOperationHash } from "viem/account-abstraction";
import { BUNDLER_RPC, ENTRY_POINT, ENTRY_POINT_VERSION, chain } from "./config.mjs";

function u256(x) {
  return typeof x === "bigint" ? x : BigInt(x);
}

/**
 * Hash for signing: same path as viem / EntryPoint v0.8 EIP-712 (`PackedUserOperation`), including
 * `factory`/`factoryData` → `initCode` exactly as `toPackedUserOperation` + `getInitCode` do.
 */
export function userOpHashFromRpc(rpcUserOp) {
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
          paymasterVerificationGasLimit: u256(
            rpcUserOp.paymasterVerificationGasLimit,
          ),
          paymasterPostOpGasLimit: u256(rpcUserOp.paymasterPostOpGasLimit),
        }
      : {}),
  };
  return getUserOperationHash({
    chainId: chain.id,
    entryPointAddress: getAddress(ENTRY_POINT),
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

export async function bundlerRpc(method, params) {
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

function applyEstimatedGas(rpcUserOp, estimated) {
  return {
    ...rpcUserOp,
    ...(estimated.preVerificationGas != null && {
      preVerificationGas: estimated.preVerificationGas,
    }),
    ...(estimated.verificationGasLimit != null && {
      verificationGasLimit: estimated.verificationGasLimit,
    }),
    ...(estimated.callGasLimit != null && {
      callGasLimit: estimated.callGasLimit,
    }),
    ...(estimated.maxFeePerGas != null && {
      maxFeePerGas: estimated.maxFeePerGas,
    }),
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
}

/** Estimate gas, sign, send, and poll for receipt. */
export async function submitUserOp(rpcUserOp, ownerAccount) {
  if (!ownerAccount.sign) {
    throw new Error("Account missing sign(); upgrade viem or use a LocalAccount");
  }

  let hashForEstimate = userOpHashFromRpc(rpcUserOp);
  let op = {
    ...rpcUserOp,
    signature: await ownerAccount.sign({ hash: hashForEstimate }),
  };

  const estimated = await bundlerRpc("eth_estimateUserOperationGas", [
    op,
    ENTRY_POINT,
  ]);
  console.log("eth_estimateUserOperationGas", estimated);

  op = applyEstimatedGas(op, estimated);

  const userOpHash = userOpHashFromRpc(op);
  if (userOpHash !== hashForEstimate) {
    op = { ...op, signature: await ownerAccount.sign({ hash: userOpHash }) };
  }

  const recovered = await recoverAddress({
    hash: userOpHash,
    signature: op.signature,
  });
  if (getAddress(recovered) !== getAddress(ownerAccount.address)) {
    throw new Error(
      `Signature does not match owner: recovered ${recovered}, owner ${ownerAccount.address}. ` +
        `Bundler would reject this as invalid account signature (-32507).`,
    );
  }

  const hash = await bundlerRpc("eth_sendUserOperation", [op, ENTRY_POINT]);
  console.log("eth_sendUserOperation userOpHash", hash);

  for (let i = 0; i < 60; i++) {
    const receipt = await bundlerRpc("eth_getUserOperationReceipt", [hash]);
    if (receipt) return receipt;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Timeout waiting for eth_getUserOperationReceipt");
}
