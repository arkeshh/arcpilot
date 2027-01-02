/**
 * ArcPilot core SDK. Pure TypeScript: no React, no browser APIs beyond Web Crypto, no network.
 *
 *   import { evaluate, runSuite, BUILTIN_SCENARIOS, TEMPLATES, buildEvidence, verifyEvidence } from '@/engine'
 */
export * from './types'
export * from './hash'
export * from './schemas'
export { runRule, getPath, parseJson, MAX_DELIVERABLE_BYTES } from './rules'
export { evaluate, hashConfig } from './evaluator'
export { applyAction, allowedActions, roleOf, rolesOf, DEFAULT_MACHINE_OPTIONS } from './jobMachine'
export { runTestCase, runSuite, compareExpected } from './simulate'
export { BUILTIN_SCENARIOS, SAMPLE_ADDRESSES, SAMPLE_BASE_TIME, SAMPLE_EXPIRY, VALID_REPORT, sampleJob } from './scenarios'
export { TEMPLATES, RULE_DEFAULTS, blankConfig, getTemplate } from './templates'
export { buildEvidence, verifyEvidence, compareEvidence, evidenceReport, computeIntegrityHash, evidenceSchema, evidenceSigningMessage, attachSignature, verifyEvidenceSignature, bindEvidenceToJob } from './evidence'
export type { SignatureReport, BindingCheck, BindingStatus, ChainJobFacts, VerificationReport } from './evidence'
export { suiteStats, compareRuns, toJUnit, toMarkdown, diffConfigs } from './reports'
export { CONFORMANCE_CASES, runConformance, runConformanceCase, runConfigConformance, buildJob } from './conformance'
export { ADVERSARIAL_SCENARIOS, VALID_HASH } from './adversarial'
export { describeConfig, describeRule } from './describe'
export { CANON_MAX_BYTES, CANON_MAX_DEPTH, CANON_VERSION, CanonError, canonicalConfigHash, canonicalJson, canonicalMetadataHash, configProjection, evaluatorSalt, metadataProjection } from './canonical'
export type { CanonicalHash } from './canonical'
