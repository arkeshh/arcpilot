#!/usr/bin/env bun
/**
 * ArcPilot MCP server (stdio). Lets an AI agent or editor call the same deterministic engine the web app uses.
 *
 *   bun run mcp
 *
 * Read-only by construction: no network, no files, no keys, no transactions. It speaks newline-delimited JSON-RPC 2.0
 * (the MCP stdio transport) and implements initialize, ping, tools/list and tools/call, with no dependencies.
 * A passing result means "the deliverable matched the configured rules", never "the work is good".
 */
import { createInterface } from 'node:readline'
import {
  ARCPILOT_VERSION,
  TEMPLATES,
  buildEvidence,
  describeConfig,
  evaluate,
  getTemplate,
  validateEvaluatorConfig,
  verifyEvidence,
  type EvaluatorConfig,
} from '../src/engine'

const MAX_LINE = 2_000_000
const PROTOCOL = '2024-11-05'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (value: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] })
const fail = (message: string) => ({ isError: true, content: [{ type: 'text', text: message }] })

function configFrom(args: Json): EvaluatorConfig | string {
  if (typeof args.template === 'string') {
    const t = getTemplate(args.template)
    return t ? t.build() : `Unknown template "${args.template}". Call list_templates for the ids.`
  }
  if (isObj(args.config)) {
    const v = validateEvaluatorConfig(args.config)
    return v.ok ? (args.config as unknown as EvaluatorConfig) : `The evaluator configuration is invalid: ${v.issues.map((i) => i.message).join('; ')}`
  }
  return 'Provide either "template" (an id from list_templates) or "config" (an evaluator configuration object).'
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback)

const TOOLS = [
  {
    name: 'list_templates',
    description: 'List the built-in evaluator templates (id, name, description).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => text(TEMPLATES.map((t) => ({ id: t.id, name: t.name, description: t.description }))),
  },
  {
    name: 'validate_config',
    description: 'Validate an evaluator configuration and describe each rule in plain English.',
    inputSchema: { type: 'object', properties: { config: { type: 'object' } }, required: ['config'], additionalProperties: false },
    run: (a: Json) => {
      if (!isObj(a.config)) return fail('"config" must be an object.')
      const v = validateEvaluatorConfig(a.config)
      return text(v.ok ? { ok: true, rules: describeConfig(a.config as unknown as EvaluatorConfig) } : { ok: false, issues: v.issues })
    },
  },
  {
    name: 'evaluate_deliverable',
    description:
      'Run an evaluator against a deliverable. Pass "template" or "config", the deliverable text, and optionally the hash the provider declared and unix-second times. Returns each rule outcome and a verdict. Deterministic checks only: a pass is not a quality judgement.',
    inputSchema: {
      type: 'object',
      properties: {
        template: { type: 'string' },
        config: { type: 'object' },
        deliverable: { type: 'string' },
        declaredHash: { type: 'string', description: 'SHA-256 the provider declared (hex, optional 0x prefix).' },
        submittedAt: { type: 'integer', description: 'Unix seconds. Defaults to now.' },
        evaluatedAt: { type: 'integer', description: 'Unix seconds. Defaults to now.' },
        jobExpiredAt: { type: 'integer', description: 'Unix seconds. Defaults to 48 hours from now.' },
        jobId: { type: 'string', description: 'If set, an evidence bundle for this job is returned too.' },
      },
      required: ['deliverable'],
      additionalProperties: false,
    },
    run: async (a: Json) => {
      const config = configFrom(a)
      if (typeof config === 'string') return fail(config)
      if (typeof a.deliverable !== 'string') return fail('"deliverable" must be a string.')
      const now = Math.floor(Date.now() / 1000)
      const evaluation = await evaluate(config, {
        rawDeliverable: a.deliverable,
        declaredHash: typeof a.declaredHash === 'string' ? a.declaredHash : undefined,
        submittedAt: num(a.submittedAt, now),
        evaluatedAt: num(a.evaluatedAt, now),
        jobExpiredAt: num(a.jobExpiredAt, now + 48 * 3600),
      })
      const evidence = typeof a.jobId === 'string' ? await buildEvidence({ evaluation, jobId: a.jobId, source: 'cli' }) : undefined
      return text({ evaluation, ...(evidence ? { evidence } : {}), note: 'Deterministic rule checks only. A pass does not establish factual accuracy or quality.' })
    },
  },
  {
    name: 'verify_evidence',
    description: 'Verify an ArcPilot evidence bundle: schema, recomputed integrity hash, internal consistency and any signature. Integrity is not authenticity and not quality.',
    inputSchema: { type: 'object', properties: { bundle: { type: 'object' } }, required: ['bundle'], additionalProperties: false },
    run: async (a: Json) => {
      if (!isObj(a.bundle)) return fail('"bundle" must be an object.')
      return text(await verifyEvidence(a.bundle))
    },
  },
]

const publicTools = () => TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))

async function handle(msg: Json): Promise<Json | null> {
  const id = msg.id as string | number | null | undefined
  const method = typeof msg.method === 'string' ? msg.method : ''
  const reply = (result: unknown): Json => ({ jsonrpc: '2.0', id: id ?? null, result })
  const error = (code: number, message: string): Json => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

  if (id === undefined) return null // a notification: never answered
  switch (method) {
    case 'initialize': {
      const asked = isObj(msg.params) && typeof msg.params.protocolVersion === 'string' ? msg.params.protocolVersion : PROTOCOL
      return reply({ protocolVersion: asked, capabilities: { tools: {} }, serverInfo: { name: 'arcpilot', version: ARCPILOT_VERSION } })
    }
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({ tools: publicTools() })
    case 'tools/call': {
      const p = isObj(msg.params) ? msg.params : {}
      const tool = TOOLS.find((t) => t.name === p.name)
      if (!tool) return error(-32602, `Unknown tool "${String(p.name)}".`)
      const args = isObj(p.arguments) ? p.arguments : {}
      try {
        return reply(await (tool.run as (a: Json) => unknown)(args))
      } catch (e) {
        return reply(fail(`The tool failed: ${e instanceof Error ? e.message : 'unknown error'}`))
      }
    }
    default:
      return error(-32601, `Method not found: ${method}`)
  }
}

// Requests are answered one at a time, in the order they arrived (JSON-RPC allows any order; in-order is easier on clients).
let queue: Promise<void> = Promise.resolve()
const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  if (!line.trim()) return
  const send = (m: Json) => process.stdout.write(`${JSON.stringify(m)}\n`)
  if (line.length > MAX_LINE) return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large.' } })
  let msg: unknown
  try {
    msg = JSON.parse(line)
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } })
  }
  if (!isObj(msg)) return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request.' } })
  const request = msg
  queue = queue.then(() => handle(request)).then((r) => { if (r) send(r) }, () => { send({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error.' } }) })
})
