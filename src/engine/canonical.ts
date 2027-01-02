import { keccak256, toBytes } from 'viem'
import { sha256Hex } from './hash'
import type { EvaluatorConfig } from './types'

/**
 * Canonicalization "arcpilot-canon/1": the byte-exact form of an evaluator configuration that gets hashed
 * before anything is registered on chain. The rules are in contracts/ArcPilotEvaluatorRegistry-design.md,
 * section 29. It is a subset of RFC 8785 (JSON Canonicalization Scheme) with a few stricter rejections.
 * Changing anything here is a new version, never an edit: old hashes must keep verifying.
 */
export const CANON_VERSION = 'arcpilot-canon/1'
export const CANON_MAX_BYTES = 1_000_000
export const CANON_MAX_DEPTH = 64

export class CanonError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CanonError'
  }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function ser(value: unknown, depth: number, path: string): string {
  if (depth > CANON_MAX_DEPTH) throw new CanonError(`Nested deeper than ${CANON_MAX_DEPTH} at ${path}`)
  if (value === null) return 'null'
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false'
    case 'string':
      if (LONE_SURROGATE.test(value)) throw new CanonError(`Lone UTF-16 surrogate in the string at ${path}; it cannot be encoded as UTF-8`)
      return JSON.stringify(value)
    case 'number': {
      if (!Number.isFinite(value)) throw new CanonError(`Non-finite number at ${path}`)
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) throw new CanonError(`Integer outside the safe range at ${path}; it is not exactly representable`)
      return Object.is(value, -0) ? '0' : JSON.stringify(value)
    }
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value
          .map((item, i) => {
            if (item === undefined) throw new CanonError(`undefined inside an array at ${path}[${i}]`)
            return ser(item, depth + 1, `${path}[${i}]`)
          })
          .join(',')}]`
      }
      const proto = Object.getPrototypeOf(value) as unknown
      if (proto !== Object.prototype && proto !== null) throw new CanonError(`Only plain objects, arrays and JSON primitives can be canonicalized (at ${path})`)
      const record = value as Record<string, unknown>
      if (Object.getOwnPropertySymbols(record).length) throw new CanonError(`Symbol keys are not allowed at ${path}`)
      const keys = Object.keys(record)
        .filter((k) => record[k] !== undefined)
        .sort() // the default sort compares UTF-16 code units, as RFC 8785 requires
      return `{${keys.map((k) => `${ser(k, depth + 1, path)}:${ser(record[k], depth + 1, `${path}.${k}`)}`).join(',')}}`
    }
    default:
      throw new CanonError(`A ${typeof value} cannot be canonicalized (at ${path})`)
  }
}

/** The canonical JSON text of any JSON-compatible value. Throws CanonError for anything outside the rules. */
export function canonicalJson(value: unknown): string {
  const text = ser(value, 0, '$')
  if (new TextEncoder().encode(text).length > CANON_MAX_BYTES) throw new CanonError(`The canonical form is larger than ${CANON_MAX_BYTES} bytes`)
  return text
}

/** Only the fields that change what an evaluator does. Name, description and timestamps are left out on purpose. */
export function configProjection(config: EvaluatorConfig) {
  return {
    canonicalization: CANON_VERSION,
    kind: 'evaluator-config',
    id: config.id,
    version: config.version,
    rules: config.rules.map((r) => ({ id: r.id, type: r.type, version: r.version, label: r.label, config: r.config })),
  }
}

export interface CanonicalHash {
  canonicalization: typeof CANON_VERSION
  /** The exact text that was hashed. */
  json: string
  /** 0x + 64 lowercase hex: SHA-256 of the UTF-8 bytes of `json`. Fits a bytes32. */
  hash: `0x${string}`
}

export async function canonicalConfigHash(config: EvaluatorConfig): Promise<CanonicalHash> {
  const json = canonicalJson(configProjection(config))
  return { canonicalization: CANON_VERSION, json, hash: `0x${await sha256Hex(json)}` }
}

export function metadataProjection(config: EvaluatorConfig, configHash: string) {
  return {
    canonicalization: CANON_VERSION,
    kind: 'evaluator-metadata',
    evaluatorId: config.id,
    configVersion: config.version,
    configHash,
    ruleCount: config.rules.length,
    ruleTypes: [...new Set(config.rules.map((r) => r.type))].sort(),
  }
}

/** The optional second hash stored with a version. It names which config it describes without putting text on chain. */
export async function canonicalMetadataHash(config: EvaluatorConfig, configHash: string): Promise<CanonicalHash> {
  const json = canonicalJson(metadataProjection(config, configHash))
  return { canonicalization: CANON_VERSION, json, hash: `0x${await sha256Hex(json)}` }
}

/** The registry salt for an evaluator: keccak256("arcpilot.evaluator.v1:" + id). */
export function evaluatorSalt(configId: string): `0x${string}` {
  if (!configId) throw new CanonError('An evaluator needs an id')
  if (LONE_SURROGATE.test(configId)) throw new CanonError('The evaluator id contains a lone surrogate')
  return keccak256(toBytes(`arcpilot.evaluator.v1:${configId}`))
}
