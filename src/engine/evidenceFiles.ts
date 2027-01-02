import { sha256Hex, normalizeHash } from './hash'
import { getPath, parseJson } from './rules'

/**
 * Missing and corrupted file detection for file-submission deliverables.
 *
 * The deliverable is a JSON document with a manifest (by default at "files": an array of
 * { path, sha256 }). The files themselves are supplied by the person verifying. Every manifest
 * entry ends up as exactly one status, and every supplied file that no entry claims is reported
 * as unexpected. Nothing here reads the network or the disk: the caller passes the bytes.
 */

export const MAX_FILES = 500
export const MAX_TOTAL_BYTES = 200 * 1024 * 1024

export type FileStatus = 'verified' | 'corrupted' | 'missing' | 'unexpected' | 'invalid-entry' | 'ambiguous'

export interface SuppliedFile { name: string; bytes: Uint8Array }

export interface FileCheckEntry {
  path: string
  status: FileStatus
  expected?: string
  actual?: string
  matchedFile?: string
  detail: string
}

export interface FileCheckReport {
  manifestPath: string
  manifestEntries: number
  /** null when no bundle hash was supplied to compare with. */
  deliverableMatchesBundle: boolean | null
  deliverableHash: string
  entries: FileCheckEntry[]
  counts: Record<FileStatus, number>
  /** True when nothing listed in the manifest is missing, corrupted, ambiguous or malformed. Extra files do not fail it. */
  ok: boolean
  error?: string
}

const emptyCounts = (): Record<FileStatus, number> => ({ verified: 0, corrupted: 0, missing: 0, unexpected: 0, 'invalid-entry': 0, ambiguous: 0 })
const basename = (p: string) => p.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? p
const normPath = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')

export async function verifyFiles(params: { deliverableText: string; bundleDeliverableHash?: string; manifestPath?: string; files: SuppliedFile[] }): Promise<FileCheckReport> {
  const manifestPath = params.manifestPath?.trim() || 'files'
  const deliverableHash = await sha256Hex(params.deliverableText)
  const bundleHash = params.bundleDeliverableHash ? normalizeHash(params.bundleDeliverableHash) : null
  const base = { manifestPath, manifestEntries: 0, deliverableHash, deliverableMatchesBundle: bundleHash ? bundleHash === deliverableHash : null, entries: [] as FileCheckEntry[], counts: emptyCounts() }
  const fail = (error: string): FileCheckReport => ({ ...base, ok: false, error })

  if (params.files.length > MAX_FILES) return fail(`Too many files (${params.files.length}). The limit is ${MAX_FILES}.`)
  const total = params.files.reduce((n, f) => n + f.bytes.byteLength, 0)
  if (total > MAX_TOTAL_BYTES) return fail(`The files total ${Math.round(total / 1048576)} MB. The limit is ${MAX_TOTAL_BYTES / 1048576} MB.`)

  const parsed = parseJson(params.deliverableText)
  if (!parsed.ok) return fail(`The deliverable is not valid JSON: ${parsed.error}`)
  const found = getPath(parsed.value, manifestPath)
  if (!found.found || !Array.isArray(found.value)) return fail(`No manifest array was found at "${manifestPath}" in the deliverable.`)
  const manifest = found.value as unknown[]
  base.manifestEntries = manifest.length

  const byFullPath = new Map<string, SuppliedFile[]>()
  const byBase = new Map<string, SuppliedFile[]>()
  for (const f of params.files) {
    const full = normPath(f.name)
    byFullPath.set(full, [...(byFullPath.get(full) ?? []), f])
    byBase.set(basename(full), [...(byBase.get(basename(full)) ?? []), f])
  }

  const claimed = new Set<SuppliedFile>()
  const seenPaths = new Set<string>()
  const entries: FileCheckEntry[] = []

  for (let i = 0; i < manifest.length; i++) {
    const raw = manifest[i] as { path?: unknown; sha256?: unknown } | null
    const path = raw && typeof raw === 'object' && typeof raw.path === 'string' ? raw.path : ''
    const expected = raw && typeof raw === 'object' && typeof raw.sha256 === 'string' ? normalizeHash(raw.sha256) : null
    if (!path || !expected) {
      entries.push({ path: path || `(entry ${i + 1})`, status: 'invalid-entry', detail: !path ? 'The entry has no path.' : 'The entry has no valid 64-character SHA-256.' })
      continue
    }
    const key = normPath(path)
    if (seenPaths.has(key)) { entries.push({ path, status: 'invalid-entry', expected, detail: 'The manifest lists this path more than once.' }); continue }
    seenPaths.add(key)

    const exact = byFullPath.get(key) ?? []
    const candidates = exact.length ? exact : (byBase.get(basename(key)) ?? [])
    if (candidates.length === 0) { entries.push({ path, status: 'missing', expected, detail: 'No supplied file has this name.' }); continue }
    if (candidates.length > 1) { entries.push({ path, status: 'ambiguous', expected, detail: `${candidates.length} supplied files match this name, so it cannot be checked. Supply the folder structure or remove duplicates.` }); continue }
    const file = candidates[0]
    claimed.add(file)
    const actual = await sha256Hex(file.bytes)
    entries.push(actual === expected
      ? { path, status: 'verified', expected, actual, matchedFile: file.name, detail: 'The file content matches the manifest hash.' }
      : { path, status: 'corrupted', expected, actual, matchedFile: file.name, detail: 'A file with this name exists but its content hash differs from the manifest: it was changed, truncated or is a different file.' })
  }

  for (const f of params.files) {
    if (!claimed.has(f)) entries.push({ path: f.name, status: 'unexpected', matchedFile: f.name, actual: await sha256Hex(f.bytes), detail: 'This file is not listed in the manifest (or its name matched no entry).' })
  }

  const counts = emptyCounts()
  for (const e of entries) counts[e.status]++
  return { ...base, entries, counts, ok: counts.missing + counts.corrupted + counts.ambiguous + counts['invalid-entry'] === 0 }
}
