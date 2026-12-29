import { describe, expect, it } from 'vitest'
import { TEMPLATES, describeConfig, describeRule } from '..'
import type { Rule } from '..'

const rule = (type: Rule['type'], config: Record<string, unknown>): Rule => ({ id: 'r', type, version: 1, label: 'x', config })

describe('plain-English rule descriptions', () => {
  it('describes every rule type of every template without leaking object text', () => {
    for (const t of TEMPLATES) {
      const lines = describeConfig(t.build())
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) {
        expect(line).not.toContain('[object Object]')
        expect(line).not.toContain('undefined')
        expect(line.length).toBeGreaterThan(20)
      }
    }
  })

  it('states the exact values being enforced', () => {
    expect(describeRule(rule('min_array_items', { path: 'sources', min: 3 }))).toContain('at least 3 items')
    expect(describeRule(rule('required_fields', { fields: ['title', 'summary'] }))).toContain('"title", "summary"')
    expect(describeRule(rule('deadline', { mode: 'before_expiry', secondsBeforeExpiry: 86400 }))).toContain('24 hours')
    expect(describeRule(rule('expected_value', { path: 'title', operator: 'not_equals', value: 'TODO' }))).toContain('must not equal "TODO"')
  })

  it('says so when the settings are invalid instead of guessing', () => {
    expect(describeRule(rule('min_array_items', { path: '' }))).toContain('cannot run')
  })

  it('is honest about what a count rule does', () => {
    expect(describeRule(rule('min_array_items', { path: 'a', min: 1 }))).toContain('counted, not read')
  })
})
