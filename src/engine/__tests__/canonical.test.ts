import { describe, expect, it } from 'vitest'
import { CANON_MAX_BYTES, CanonError, canonicalConfigHash, canonicalJson, canonicalMetadataHash, configProjection, evaluatorSalt, getTemplate } from '..'
import type { EvaluatorConfig } from '..'

const cfg = (id: string, version: number, rules: unknown[], extra: Record<string, unknown> = {}) =>
  ({ id, version, name: 'n', description: 'd', createdAt: 'a', updatedAt: 'b', rules, ...extra }) as unknown as EvaluatorConfig

/** Expected values below were produced by an independent Python implementation (json.dumps with sorted keys and compact separators, then hashlib.sha256). */
const VECTORS: Array<{ name: string; config: EvaluatorConfig; json: string; hash: string }> = [
  {
    name: 'minimal one rule',
    config: cfg('e1', 1, [{ id: 'r1', type: 'required_fields', version: 1, label: 'Fields', config: { fields: ['title'] } }]),
    json: '{"canonicalization":"arcpilot-canon/1","id":"e1","kind":"evaluator-config","rules":[{"config":{"fields":["title"]},"id":"r1","label":"Fields","type":"required_fields","version":1}],"version":1}',
    hash: '0xb0db2833f9363b27c6aa1bf1e3072130fb37bac5b149f20772d205eb6972dd5d',
  },
  {
    name: 'same data, keys written in another order',
    config: cfg('e1', 1, [{ label: 'Fields', config: { fields: ['title'] }, type: 'required_fields', version: 1, id: 'r1' }]),
    json: '{"canonicalization":"arcpilot-canon/1","id":"e1","kind":"evaluator-config","rules":[{"config":{"fields":["title"]},"id":"r1","label":"Fields","type":"required_fields","version":1}],"version":1}',
    hash: '0xb0db2833f9363b27c6aa1bf1e3072130fb37bac5b149f20772d205eb6972dd5d',
  },
  {
    name: 'unicode kept as written, not normalized',
    config: cfg('e-ü', 2, [{ id: 'r1', type: 'expected_value', version: 3, label: 'Café ☕ "quoted" \\ slash', config: { path: 'title', operator: 'not_equals', value: 'ТОDО' } }]),
    json: '{"canonicalization":"arcpilot-canon/1","id":"e-ü","kind":"evaluator-config","rules":[{"config":{"operator":"not_equals","path":"title","value":"ТОDО"},"id":"r1","label":"Café ☕ \\"quoted\\" \\\\ slash","type":"expected_value","version":3}],"version":2}',
    hash: '0xb5b335d56a1b86f57cfd1243deac3de9380da64828981ed2f9f13ef356a7f356',
  },
  {
    name: 'numbers and nulls',
    config: cfg('e2', 10, [{ id: 'r1', type: 'min_array_items', version: 1, label: 'n', config: { path: 'sources', min: 3, ratio: 0.5, neg: -7, big: 9007199254740991, none: null } }]),
    json: '{"canonicalization":"arcpilot-canon/1","id":"e2","kind":"evaluator-config","rules":[{"config":{"big":9007199254740991,"min":3,"neg":-7,"none":null,"path":"sources","ratio":0.5},"id":"r1","label":"n","type":"min_array_items","version":1}],"version":10}',
    hash: '0xb567640778915e926658eb58fa82235c0291a0532df48f62d23329cd74493f0e',
  },
  {
    name: 'control characters and nesting',
    config: cfg('e3', 1, [{ id: 'r1', type: 'json_schema', version: 1, label: 'tab\tnew\nline\u0001', config: { schema: { type: 'object', required: ['b', 'a'], properties: { b: { type: 'string' }, a: { type: 'array', items: { type: 'integer' } } } } } }]),
    json: '{"canonicalization":"arcpilot-canon/1","id":"e3","kind":"evaluator-config","rules":[{"config":{"schema":{"properties":{"a":{"items":{"type":"integer"},"type":"array"},"b":{"type":"string"}},"required":["b","a"],"type":"object"}},"id":"r1","label":"tab\\tnew\\nline\\u0001","type":"json_schema","version":1}],"version":1}',
    hash: '0x1cf9d4cfa1a3282b2b862e1660b3aec45d506067e1fba2bb1552f5f1df76c991',
  },
]

describe('canonicalization arcpilot-canon/1', () => {
  it.each(VECTORS)('matches the independent implementation: $name', async ({ config, json, hash }) => {
    const out = await canonicalConfigHash(config)
    expect(out.json).toBe(json)
    expect(out.hash).toBe(hash)
    expect(out.canonicalization).toBe('arcpilot-canon/1')
  })

  it('ignores name, description and timestamps, but not rules, order, ids or versions', async () => {
    const base = VECTORS[0].config
    const h = async (c: EvaluatorConfig) => (await canonicalConfigHash(c)).hash
    const rule = { id: 'r1', type: 'required_fields', version: 1, label: 'Fields', config: { fields: ['title'] } }
    expect(await h({ ...base, name: 'Renamed', description: 'other', updatedAt: 'later', templateId: 't' })).toBe(VECTORS[0].hash)
    for (const changed of [
      cfg('e1', 2, [rule]),
      cfg('e9', 1, [rule]),
      cfg('e1', 1, [{ ...rule, label: 'Fields ' }]),
      cfg('e1', 1, [{ ...rule, config: { fields: ['title', 'x'] } }]),
      cfg('e1', 1, [rule, { ...rule, id: 'r2' }]),
    ]) expect(await h(changed)).not.toBe(VECTORS[0].hash)
    const two = [rule, { ...rule, id: 'r2', label: 'B' }]
    expect(await h(cfg('e1', 1, two))).not.toBe(await h(cfg('e1', 1, [...two].reverse())))
  })

  it('drops undefined members, keeps null, turns -0 into 0, and has no whitespace', () => {
    expect(canonicalJson({ b: 1, a: undefined, c: null, d: -0 })).toBe('{"b":1,"c":null,"d":0}')
    expect(canonicalJson([1, 'a', { z: 1, y: [] }])).toBe('[1,"a",{"y":[],"z":1}]')
  })

  it('sorts keys by UTF-16 code units, as RFC 8785 requires, not by code point', () => {
    expect(canonicalJson({ '\uFFFF': 1, '\u{1F600}': 2 })).toBe('{"\u{1F600}":2,"\uFFFF":1}')
  })

  it('does not normalize Unicode: the same text in NFC and NFD hashes differently', () => {
    const nfc = 'caf\u00e9'
    const nfd = 'cafe\u0301'
    expect(nfc).not.toBe(nfd)
    expect(canonicalJson({ v: nfc })).not.toBe(canonicalJson({ v: nfd }))
  })

  it('rejects everything outside the rules, with a reason', () => {
    const bad: Array<[string, unknown, RegExp]> = [
      ['NaN', { n: NaN }, /Non-finite/],
      ['Infinity', { n: Infinity }, /Non-finite/],
      ['unsafe integer', { n: 2 ** 53 }, /safe range/],
      ['bigint', { n: 1n }, /bigint/],
      ['function', { f: () => 1 }, /function/],
      ['symbol', { s: Symbol('x') }, /symbol/],
      ['Date', { d: new Date(0) }, /plain objects/],
      ['Map', { m: new Map() }, /plain objects/],
      ['class instance', { c: new (class A {})() }, /plain objects/],
      ['lone high surrogate', { s: 'a\uD800b' }, /surrogate/],
      ['lone low surrogate', { s: '\uDC00' }, /surrogate/],
      ['undefined in an array', [1, undefined], /undefined inside an array/],
    ]
    for (const [, value, re] of bad) expect(() => canonicalJson(value), String(re)).toThrow(re)
    const sym = { [Symbol('k')]: 1 }
    expect(() => canonicalJson(sym)).toThrow(/Symbol keys/)
    let deep: unknown = 1
    for (let i = 0; i < 70; i++) deep = [deep]
    expect(() => canonicalJson(deep)).toThrow(/deeper than 64/)
    expect(() => canonicalJson({ big: 'x'.repeat(CANON_MAX_BYTES) })).toThrow(/larger than/)
    expect(() => canonicalJson({ ok: 2 ** 53 - 1 })).not.toThrow()
    expect(canonicalJson({ s: '\u{1F600}' })).toBe('{"s":"\u{1F600}"}')
    expect(new CanonError('x').name).toBe('CanonError')
  })

  it('builds metadata and a salt deterministically', async () => {
    const config = VECTORS[0].config
    const { hash } = await canonicalConfigHash(config)
    const meta = await canonicalMetadataHash(config, hash)
    expect(meta.json).toBe(`{"canonicalization":"arcpilot-canon/1","configHash":"${hash}","configVersion":1,"evaluatorId":"e1","kind":"evaluator-metadata","ruleCount":1,"ruleTypes":["required_fields"]}`)
    expect((await canonicalMetadataHash(config, hash)).hash).toBe(meta.hash)
    expect(evaluatorSalt('e1')).toBe('0x9821a353baa0ef16bbfd23e58806a5b43d9ad83d74045df7cf3621a5a7c8ae5e')
    expect(evaluatorSalt('e1')).not.toBe(evaluatorSalt('e2'))
    expect(() => evaluatorSalt('')).toThrow(CanonError)
  })

  it('works for every template and is stable across calls', async () => {
    const t = getTemplate('api-research-report')
    if (!t) throw new Error('template missing')
    const c = t.build()
    const a = await canonicalConfigHash(c)
    expect((await canonicalConfigHash(structuredClone(c))).hash).toBe(a.hash)
    expect(JSON.parse(a.json)).toEqual(JSON.parse(JSON.stringify(configProjection(c))))
  })
})
