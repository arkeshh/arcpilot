import { describe, expect, it } from 'vitest'
import { VALID_REPORT } from '..'

/** Talks to the real server process over stdio, the way an MCP client does. */
interface Reply {
  id?: number
  result: { serverInfo: { name: string }; tools: Array<{ name: string }>; content: Array<{ text: string }>; isError?: boolean }
  error: { code: number }
}
type Spawn = typeof import('node:child_process').spawn
// The template's browser polyfills replace 'node:child_process' in the bundler, so load the real module at runtime.
const spawn = ((...args: Parameters<Spawn>) => {
  const cp = process.getBuiltinModule('node:child_process')
  return cp.spawn(...args)
}) as Spawn

async function session(messages: object[]): Promise<Reply[]> {
  const child = spawn('bun', ['run', 'mcp/arcpilot-mcp.ts'], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buffer = ''
  const replies: Reply[] = []
  const expected = messages.filter((m) => 'id' in m).length
  const done = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP server answered ${replies.length} of ${expected}`)), 20000)
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString()
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const l of lines) if (l.trim()) replies.push(JSON.parse(l) as Reply)
      if (replies.length >= expected) { clearTimeout(timer); resolve() }
    })
  })
  for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`)
  await done
  child.kill()
  return replies
}

const call = (id: number, name: string, args: object) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })
interface Payload {
  ok?: boolean
  evaluation: { verdict: string; checks: Array<{ ruleId: string; result: string }> }
  evidence?: Record<string, unknown>
}
const payload = (r: Reply) => JSON.parse(r.result.content[0].text) as Payload

describe('arcpilot MCP server', () => {
  it('initializes, lists tools, and answers no notification', async () => {
    const r = await session([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ])
    expect(r).toHaveLength(2)
    expect(r[0].result.serverInfo.name).toBe('arcpilot')
    expect((r[1].result.tools as Array<{ name: string }>).map((t) => t.name).sort()).toEqual(['evaluate_deliverable', 'list_templates', 'validate_config', 'verify_evidence'])
  }, 30000)

  it('evaluates a deliverable with real rule results, and rejects a tampered evidence bundle', async () => {
    const hash = (await import('..')).sha256Hex
    const declared = await hash(VALID_REPORT)
    const base = 1_800_000_000
    const r = await session([
      call(1, 'evaluate_deliverable', { template: 'api-research-report', deliverable: VALID_REPORT, declaredHash: declared, submittedAt: base + 3600, evaluatedAt: base + 7200, jobExpiredAt: base + 172800, jobId: '7' }),
      call(2, 'evaluate_deliverable', { template: 'api-research-report', deliverable: VALID_REPORT, declaredHash: 'a'.repeat(64), submittedAt: base + 3600, evaluatedAt: base + 7200, jobExpiredAt: base + 172800 }),
    ])
    const ok = payload(r[0])
    expect(ok.evaluation.verdict).toBe('complete')
    const bad = payload(r[1])
    expect(bad.evaluation.verdict).toBe('reject')
    expect(bad.evaluation.checks.filter((c) => c.result !== 'pass').map((c) => c.ruleId)).toEqual(['r_hash'])

    const tampered = { ...(ok.evidence ?? {}), verdictReason: 'edited after the fact' }
    const v = await session([call(1, 'verify_evidence', { bundle: ok.evidence }), call(2, 'verify_evidence', { bundle: tampered })])
    expect(payload(v[0]).ok).toBe(true)
    expect(payload(v[1]).ok).toBe(false)
  }, 30000)

  it('returns errors, not crashes, for bad input', async () => {
    const r = await session([
      call(1, 'evaluate_deliverable', { template: 'nope', deliverable: 'x' }),
      call(2, 'evaluate_deliverable', { deliverable: 5 }),
      call(3, 'does_not_exist', {}),
      { jsonrpc: '2.0', id: 4, method: 'resources/list' },
      call(5, 'validate_config', { config: { name: 'broken' } }),
    ])
    expect(r[0].result.isError).toBe(true)
    expect(r[1].result.isError).toBe(true)
    expect(r[2].error.code).toBe(-32602)
    expect(r[3].error.code).toBe(-32601)
    expect(payload(r[4]).ok).toBe(false)
  }, 30000)
})
