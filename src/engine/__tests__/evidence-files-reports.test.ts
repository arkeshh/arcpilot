import { describe, expect, it } from 'vitest'
import { verifyFiles } from '../evidenceFiles'
import { buildShareReport, buildVerificationReport, shareReportMarkdown, verificationReportMarkdown, DEFAULT_SHARE_OPTIONS } from '../evidenceReports'
import { buildEvidence, evaluate, getTemplate, sha256Hex, verifyEvidence } from '..'
import { VALID_REPORT } from '../scenarios'

const enc = (s: string) => new TextEncoder().encode(s)
const file = (name: string, body: string) => ({ name, bytes: enc(body) })

async function manifest(entries: Array<{ path: string; body: string }>) {
  const files = []
  for (const e of entries) files.push({ path: e.path, sha256: await sha256Hex(enc(e.body)) })
  return JSON.stringify({ title: 't', files })
}

describe('verifyFiles', () => {
  it('verifies matching files and ignores file order', async () => {
    const text = await manifest([{ path: 'a.txt', body: 'A' }, { path: 'dir/b.txt', body: 'B' }])
    const r = await verifyFiles({ deliverableText: text, files: [file('dir/b.txt', 'B'), file('a.txt', 'A')] })
    expect(r.ok).toBe(true)
    expect(r.counts.verified).toBe(2)
  })

  it('detects a corrupted file (same name, different bytes)', async () => {
    const text = await manifest([{ path: 'a.txt', body: 'A' }])
    const r = await verifyFiles({ deliverableText: text, files: [file('a.txt', 'A!')] })
    expect(r.ok).toBe(false)
    expect(r.entries[0]?.status).toBe('corrupted')
    expect(r.entries[0]?.actual).not.toBe(r.entries[0]?.expected)
  })

  it('detects a missing file and reports an extra one as unexpected without failing on it alone', async () => {
    const text = await manifest([{ path: 'a.txt', body: 'A' }, { path: 'b.txt', body: 'B' }])
    const missing = await verifyFiles({ deliverableText: text, files: [file('a.txt', 'A')] })
    expect(missing.ok).toBe(false)
    expect(missing.counts.missing).toBe(1)
    const extra = await verifyFiles({ deliverableText: text, files: [file('a.txt', 'A'), file('b.txt', 'B'), file('notes.md', 'x')] })
    expect(extra.ok).toBe(true)
    expect(extra.counts.unexpected).toBe(1)
  })

  it('matches by base name when folders are not supplied, and flags ambiguous names', async () => {
    const text = await manifest([{ path: 'data/a.txt', body: 'A' }])
    expect((await verifyFiles({ deliverableText: text, files: [file('a.txt', 'A')] })).ok).toBe(true)
    const amb = await verifyFiles({ deliverableText: text, files: [file('x/a.txt', 'A'), file('y/a.txt', 'A')] })
    expect(amb.ok).toBe(false)
    expect(amb.entries.find((e) => e.path === 'data/a.txt')?.status).toBe('ambiguous')
  })

  it('flags malformed and duplicate manifest entries', async () => {
    const good = await sha256Hex(enc('A'))
    const text = JSON.stringify({ files: [{ path: 'a.txt', sha256: good }, { path: 'a.txt', sha256: good }, { path: 'b.txt' }, { sha256: good }, 'oops'] })
    const r = await verifyFiles({ deliverableText: text, files: [file('a.txt', 'A')] })
    expect(r.counts['invalid-entry']).toBe(4)
    expect(r.ok).toBe(false)
  })

  it('accepts 0x prefixed and upper-case manifest hashes', async () => {
    const h = (await sha256Hex(enc('A'))).toUpperCase()
    const r = await verifyFiles({ deliverableText: JSON.stringify({ files: [{ path: 'a', sha256: `0x${h}` }] }), files: [file('a', 'A')] })
    expect(r.ok).toBe(true)
  })

  it('compares the deliverable with the bundle hash and reports bad input instead of throwing', async () => {
    const text = await manifest([{ path: 'a', body: 'A' }])
    expect((await verifyFiles({ deliverableText: text, bundleDeliverableHash: await sha256Hex(text), files: [] })).deliverableMatchesBundle).toBe(true)
    expect((await verifyFiles({ deliverableText: text, bundleDeliverableHash: 'a'.repeat(64), files: [] })).deliverableMatchesBundle).toBe(false)
    expect((await verifyFiles({ deliverableText: 'not json', files: [] })).error).toMatch(/not valid JSON/)
    expect((await verifyFiles({ deliverableText: '{"x":1}', files: [] })).error).toMatch(/No manifest array/)
    expect((await verifyFiles({ deliverableText: text, manifestPath: 'nope', files: [] })).error).toMatch(/nope/)
    const many = Array.from({ length: 501 }, (_, i) => file(`f${i}`, 'x'))
    expect((await verifyFiles({ deliverableText: text, files: many })).error).toMatch(/Too many files/)
  })
})

async function sampleBundle() {
  const cfg = getTemplate('api-research-report')!.build()
  const evaluation = await evaluate(cfg, { rawDeliverable: VALID_REPORT, declaredHash: await sha256Hex(VALID_REPORT), submittedAt: 1_800_000_000, evaluatedAt: 1_800_000_100, jobExpiredAt: 1_800_200_000 })
  return buildEvidence({ evaluation, jobId: '42', chainId: 5042002, contractAddress: '0x0747EEf0706327138c69792bF28Cd525089e4583', source: 'manual' })
}

describe('verification and share reports', () => {
  it('builds a complete verification report and marks a tampered bundle as failed', async () => {
    const b = await sampleBundle()
    const ver = await verifyEvidence(b)
    const doc = buildVerificationReport(b, ver, { generatedAt: '2027-01-02T00:00:00.000Z' })
    expect(doc.overall).toBe('verified')
    expect(doc.integrity.matches).toBe(true)
    expect(doc.integrity.stored).toBe(doc.integrity.recomputed)
    expect(doc.checks.length).toBe(b.checks.length)
    expect(verificationReportMarkdown(doc)).toContain('## How to reproduce')
    const tampered = { ...b, verdictReason: 'edited' }
    const bad = buildVerificationReport(tampered, await verifyEvidence(tampered), {})
    expect(bad.overall).toBe('failed')
    expect(bad.integrity.matches).toBe(false)
  })

  it('includes a failing file check in the overall result', async () => {
    const b = await sampleBundle()
    const ver = await verifyEvidence(b)
    const text = await manifest([{ path: 'a', body: 'A' }])
    const files = await verifyFiles({ deliverableText: text, files: [file('a', 'CHANGED')] })
    const doc = buildVerificationReport(b, ver, { files })
    expect(doc.overall).toBe('failed')
    expect(verificationReportMarkdown(doc)).toContain('CORRUPTED')
  })

  it('share report removes addresses, values and explanations by default and lists what it removed', async () => {
    const b = await sampleBundle()
    const ver = await verifyEvidence(b)
    const doc = buildShareReport(b, ver, DEFAULT_SHARE_OPTIONS, { generatedAt: 'x' })
    const json = JSON.stringify(doc)
    expect(json).not.toMatch(/0x[0-9a-fA-F]{40}\b/)
    expect(json).toContain('[address-1]')
    expect(doc.rules.every((r) => !('actual' in r) && !('expected' in r) && !('explanation' in r))).toBe(true)
    expect(doc.redactions.join(' ')).toMatch(/addresses/)
    expect(doc.counts.rules).toBe(b.checks.length)
    expect(shareReportMarkdown(doc)).toContain('What was removed from this copy')
    expect(doc.integrity.note).toMatch(/cannot be re-verified/)
  })

  it('share report keeps details only when the options allow it, and maps the same address to the same placeholder', async () => {
    const b = await sampleBundle()
    const ver = await verifyEvidence(b)
    const open = buildShareReport(b, ver, { redactAddresses: false, omitValues: false, omitExplanations: false, omitLabels: false })
    expect(JSON.stringify(open)).toContain('0x0747EEf0706327138c69792bF28Cd525089e4583')
    expect(open.rules[0]).toHaveProperty('explanation')
    const redacted = buildShareReport({ ...b, contractAddress: '0x0747EEf0706327138c69792bF28Cd525089e4583' }, ver, { ...DEFAULT_SHARE_OPTIONS, omitLabels: true })
    expect(redacted.rules[0]).not.toHaveProperty('label')
    expect(redacted.job.contract).toBe('[address-1]')
  })

  it('does not leak the local label or deliverable text', async () => {
    const b = await sampleBundle()
    const doc = buildShareReport(b, await verifyEvidence(b))
    const json = JSON.stringify(doc)
    expect(json).not.toContain('Arc API Landscape')
    expect(json).not.toContain('docs.arc.io')
  })
})
