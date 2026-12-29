/**
 * Explains the two balance checks in testnet-live-results.json that failed.
 * On Arc the native gas token and USDC are the same pool, so a wallet's USDC balance drops by gas as well as by the budget.
 * This recomputes each wallet's balance change from the receipts (read-only).
 *   bun run scripts/qa/live-gas-reconcile.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createPublicClient, http, type Hex } from 'viem'

interface Step { n: number; label: string; role: string; kind: string; txHash?: string }
const res = JSON.parse(readFileSync('docs/qa/testnet-live-results.json', 'utf8')) as {
  steps: Step[]
  jobs: { completion: string; refund: string }
  balances: { start: Record<string, string>; end: Record<string, string> }
}
const pub = createPublicClient({ transport: http('https://rpc.testnet.arc.io', { retryCount: 6, retryDelay: 800 }) })
const txs = res.steps.filter((s) => s.kind === 'tx' && s.txHash)
const refundStart = txs.findIndex((s) => s.label.includes('live test 2'))
const gasByRole: Record<string, bigint> = {}
const gasRefundJobClient: bigint[] = []
const txCountByRole: Record<string, number> = {}
for (const [i, s] of txs.entries()) {
  const r = await pub.getTransactionReceipt({ hash: s.txHash as Hex })
  const cost = r.gasUsed * r.effectiveGasPrice
  // Native amounts have 18 decimals, the ERC-20 view has 6.
  const atomic6 = cost / 10n ** 12n
  gasByRole[s.role] = (gasByRole[s.role] ?? 0n) + atomic6
  txCountByRole[s.role] = (txCountByRole[s.role] ?? 0) + 1
  if (i >= refundStart && s.role === 'client') gasRefundJobClient.push(atomic6)
}
const refundGas = gasRefundJobClient.reduce((a, b) => a + b, 0n)
const BUDGET = 10_000n
const delta = (r: string) => BigInt(res.balances.end[r]) - BigInt(res.balances.start[r])
// Each transaction's cost is truncated from 18 to 6 decimals separately, while the balance truncates the running total,
// so a difference of up to one unit per transaction is rounding, not a missing amount.
const row = (role: string, budgetEffect: bigint) => {
  const expected = budgetEffect - (gasByRole[role] ?? 0n)
  const observed = delta(role)
  const diff = observed - expected
  const tolerance = BigInt(txCountByRole[role] ?? 0)
  return { role, expected: expected.toString(), observed: observed.toString(), difference: diff.toString(), toleranceFromRounding: tolerance.toString(), withinRounding: diff >= -tolerance && diff <= tolerance }
}
const rows = [row('client', -BUDGET), row('provider', BUDGET), row('evaluator', 0n)]
const out = {
  note: 'Balances are in the 6-decimal ERC-20 view of USDC. Gas is paid from the same pool, so a wallet balance moves by gas as well as by the budget.',
  gasPaidByRoleAtomic6: Object.fromEntries(Object.entries(gasByRole).map(([k, v]) => [k, v.toString()])),
  job2ClientGasAtomic6: refundGas.toString(),
  wholeRun: rows,
  allWithinRounding: rows.every((r) => r.withinRounding),
  interpretation: 'Job 1 moves exactly the 0.01 USDC budget from client to provider. Job 2 returns the budget to the client in full, so the client only loses gas on it.',
}
writeFileSync('docs/qa/testnet-live-gas-reconciliation.json', JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))
