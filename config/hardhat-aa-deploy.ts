/**
 * Hardhat config wrapper for deploying account-abstraction CREATE2 contracts.
 * Uses DEPLOYER_PRIVATE_KEY + RPC_URL from the repo `.env` (see scripts/deploy-entrypoint.sh).
 */
import path from 'node:path'
import type { HardhatUserConfig } from 'hardhat/config'
import base from '../lib/account-abstraction/hardhat.config'

const aaRoot = path.join(__dirname, '..', 'lib', 'account-abstraction')
const rpcUrl = process.env.RPC_URL ?? process.env.NODE_HTTP ?? 'http://127.0.0.1:8545'
const deployerKey = process.env.DEPLOYER_PRIVATE_KEY
const chainId = process.env.CHAIN_ID ? Number(process.env.CHAIN_ID) : undefined

const config: HardhatUserConfig = {
  ...base,
  paths: {
    root: aaRoot,
    sources: path.join(aaRoot, 'contracts'),
    tests: path.join(aaRoot, 'test'),
    cache: path.join(aaRoot, 'cache'),
    artifacts: path.join(aaRoot, 'artifacts'),
  },
  networks: {
    ...base.networks,
    /** Use this network for repo deploy scripts (not `dev`, which caches chain id 31337). */
    aa4337: {
      url: rpcUrl,
      ...(chainId != null ? { chainId } : {}),
      ...(deployerKey ? { accounts: [deployerKey] } : {}),
    },
  },
}

export default config
