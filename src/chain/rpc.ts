import { getChain } from '@/onchain-facts'
import { getState } from '@/store/store'

const ARC_TESTNET = 5042002

/** The RPC ArcPilot reads a chain through: the registry default, or the user's own Arc Testnet RPC when one is set in Settings. */
export function rpcFor(chainId: number): string | undefined {
  const custom = getState().settings.arcTestnetRpc
  if (chainId === ARC_TESTNET && custom) return custom
  return getChain(chainId)?.rpcUrls[0]
}
