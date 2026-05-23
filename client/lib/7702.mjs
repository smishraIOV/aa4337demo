import { concat, parseEther } from "viem";
import { deployer, owner, ownerWallet, publicClient } from "./config.mjs";

export async function ensure7702Delegation(sender, delegate) {
  const code = await publicClient.getBytecode({ address: sender });
  const expectedPrefix = concat(["0xef0100", delegate]);
  if (code?.toLowerCase() === expectedPrefix.toLowerCase()) {
    console.log("7702 delegation already set on", sender);
    return;
  }

  const balance = await publicClient.getBalance({ address: sender });
  if (balance < parseEther("0.01")) {
    const fundHash = await deployer.sendTransaction({
      to: sender,
      value: parseEther("1"),
    });
    await publicClient.waitForTransactionReceipt({ hash: fundHash });
    console.log("Funded EOA for delegation gas", sender);
  }

  console.log("Setting 7702 delegation:", sender, "->", delegate);
  const authorization = await ownerWallet.signAuthorization({
    account: owner,
    contractAddress: delegate,
  });
  const hash = await ownerWallet.sendTransaction({
    authorizationList: [authorization],
    to: sender,
    value: 0n,
  });
  await publicClient.waitForTransactionReceipt({ hash });

  const after = await publicClient.getBytecode({ address: sender });
  if (!after || after.length < 46) {
    throw new Error(`Delegation failed; code=${after}`);
  }
  console.log("Delegation tx", hash);
}
