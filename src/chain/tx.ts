/**
 * Helpers for sending a transaction from the user's wallet without ever guessing about its fate.
 * Nothing here sends anything by itself; callers do, after an explicit confirmation.
 */

export type SendFailure = 'rejected' | 'insufficient-funds' | 'wrong-chain' | 'rpc' | 'unknown'

function collect(e: unknown, out: string[] = [], codes: unknown[] = [], depth = 0): { text: string; codes: unknown[] } {
  if (e && typeof e === 'object' && depth < 8) {
    const x = e as { name?: unknown; message?: unknown; shortMessage?: unknown; details?: unknown; code?: unknown; cause?: unknown }
    for (const v of [x.name, x.message, x.shortMessage, x.details]) if (typeof v === 'string') out.push(v)
    codes.push(x.code)
    collect(x.cause, out, codes, depth + 1)
  } else if (typeof e === 'string') out.push(e)
  return { text: out.join(' '), codes }
}

/** Turns whatever the wallet or RPC threw into a category and a sentence the user can act on. */
export function classifySendError(e: unknown): { kind: SendFailure; message: string } {
  const { text, codes } = collect(e)
  if (codes.includes(4001) || /UserRejected|user rejected|rejected the request|denied transaction|User denied/i.test(text))
    return { kind: 'rejected', message: 'You declined the request in your wallet. Nothing was sent.' }
  if (/insufficient funds|exceeds the balance|insufficient balance|gas required exceeds allowance/i.test(text))
    return { kind: 'insufficient-funds', message: 'The wallet does not hold enough testnet USDC (which pays the gas on Arc) for this transaction.' }
  if (/chain mismatch|does not match the target chain|ChainMismatch|wrong network|chain id|switch/i.test(text) && /chain|network/i.test(text))
    return { kind: 'wrong-chain', message: 'The wallet is on a different network than Arc Testnet. Switch the wallet to Arc Testnet and try again.' }
  if (/HTTP request failed|fetch failed|Failed to fetch|timeout|429|Too Many Requests|rate limit|Request exceeds defined limit|network error|ECONN/i.test(text))
    return { kind: 'rpc', message: 'The RPC did not answer. The transaction may or may not have been sent: check your wallet activity before trying again.' }
  return { kind: 'unknown', message: text ? `The transaction could not be sent: ${text.slice(0, 220)}` : 'The transaction could not be sent.' }
}

export interface ReceiptLike { status: 'success' | 'reverted'; contractAddress?: string | null; blockNumber?: bigint; gasUsed?: bigint; from?: string }
export interface ReceiptClient { getTransactionReceipt(args: { hash: `0x${string}` }): Promise<ReceiptLike> }

export type ReceiptOutcome =
  | { kind: 'receipt'; receipt: ReceiptLike; rpcErrors: number }
  | { kind: 'timeout'; rpcErrors: number }

/**
 * Polls for a receipt. A receipt that does not exist yet and an RPC error both mean "keep asking": neither is a result.
 * Returns `timeout`, never a success, when nothing confirmed in time; the caller must then say the transaction is unconfirmed.
 */
export async function waitForReceipt(
  client: ReceiptClient,
  hash: `0x${string}`,
  opts: { timeoutMs?: number; intervalMs?: number; onTick?: (elapsedMs: number, rpcErrors: number) => void; now?: () => number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<ReceiptOutcome> {
  const timeoutMs = opts.timeoutMs ?? 300_000
  const intervalMs = opts.intervalMs ?? 2_000
  const now = opts.now ?? (() => Date.now())
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const started = now()
  let rpcErrors = 0
  for (;;) {
    try {
      const receipt = await client.getTransactionReceipt({ hash })
      return { kind: 'receipt', receipt, rpcErrors }
    } catch (e) {
      // "not found yet" is the normal state while pending; anything else is an RPC problem worth counting.
      if (!/could not be found|not found|TransactionReceiptNotFound/i.test(collect(e).text)) rpcErrors++
    }
    const elapsed = now() - started
    opts.onTick?.(elapsed, rpcErrors)
    if (elapsed >= timeoutMs) return { kind: 'timeout', rpcErrors }
    await sleep(intervalMs)
  }
}
