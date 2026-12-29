import { useQuery } from '@tanstack/react-query'
import { makeClient } from '@/chain/erc8183'
import { rpcFor } from '@/chain/rpc'
import { getChain } from '@/onchain-facts'
import { useStore } from '@/store/store'

export const ARC_TESTNET = 5042002

/** Live Arc Testnet head, read from the registry RPC. Shared by the top bar, the sidebar and the Overview. */
export function useNetworkStatus() {
  const chain = getChain(ARC_TESTNET)
  const custom = useStore((s) => s.settings.arcTestnetRpc)
  return useQuery({
    queryKey: ['arc-testnet-head', custom],
    enabled: !!chain,
    refetchInterval: 30_000,
    retry: 1,
    queryFn: async () => {
      const c = makeClient(rpcFor(ARC_TESTNET) ?? chain!.rpcUrls[0])
      const [id, block] = await Promise.all([c.getChainId(), c.getBlockNumber()])
      return { id, block }
    },
  })
}
