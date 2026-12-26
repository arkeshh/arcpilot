/** Hashing and canonical JSON helpers. SHA-256 comes from the Web Crypto API (browser, Bun and Node 20+). */

const encoder = new TextEncoder()

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return toHex(digest)
}

/**
 * Canonical JSON used for every ArcPilot hash: object keys sorted recursively, no whitespace,
 * `undefined` members dropped. Two semantically identical documents always hash identically.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const out = JSON.stringify(value)
    return out === undefined ? 'null' : out
  }
  if (Array.isArray(value)) return '[' + value.map((v) => canonicalize(v)).join(',') + ']'
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(obj[k])).join(',') + '}'
}

export async function hashCanonical(value: unknown): Promise<string> {
  return sha256Hex(canonicalize(value))
}

const HEX64 = /^(0x)?[0-9a-fA-F]{64}$/

/** Returns a lowercase 64-char hex string, or null when the input is not a SHA-256 / bytes32 hex value. */
export function normalizeHash(input: string | undefined | null): string | null {
  if (!input) return null
  const trimmed = input.trim()
  if (!HEX64.test(trimmed)) return null
  return trimmed.replace(/^0x/i, '').toLowerCase()
}

export function toBytes32(hexHash: string): string {
  return '0x' + hexHash.replace(/^0x/i, '').toLowerCase()
}

export function newId(prefix: string): string {
  const rand = globalThis.crypto.getRandomValues(new Uint8Array(6))
  return prefix + '_' + Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')
}
