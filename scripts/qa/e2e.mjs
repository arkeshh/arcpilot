/* oxlint-disable */
/**
 * Browser QA for ArcPilot (Playwright). Drives the real UI against a running build.
 *
 *   bunx vite build && bunx vite preview --port 4173 &
 *   PLAYWRIGHT_MODULE=/path/to/node_modules/playwright/index.mjs node scripts/qa/e2e.mjs
 *
 * Playwright is not a project dependency. Install it separately (`bun add -d playwright && bunx playwright install chromium`).
 * Writes docs/qa/e2e-results.json and docs/qa/screenshots/*.jpg. Statuses are PASS or FAIL; nothing is pre-filled.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright')
const BASE = process.env.BASE_URL ?? 'http://localhost:4173'
const OUT = 'docs/qa'
mkdirSync(`${OUT}/screenshots`, { recursive: true })

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
const page = await ctx.newPage()
const consoleErrors = []
const pageErrors = []
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 300)))
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)))

const results = []
async function check(id, title, fn) {
  const t0 = Date.now()
  try {
    const note = await fn()
    results.push({ id, title, status: 'PASS', note: note ?? '', ms: Date.now() - t0 })
    console.log(`PASS ${id} ${title}${note ? ` (${note})` : ''}`)
  } catch (e) {
    const msg = String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 300)
    results.push({ id, title, status: 'FAIL', note: msg, ms: Date.now() - t0 })
    await page.screenshot({ path: `${OUT}/screenshots/FAIL-${id}.jpg`, type: 'jpeg', quality: 50 }).catch(() => undefined)
    console.log(`FAIL ${id} ${title}: ${msg}`)
  }
}
const ok = (cond, msg) => {
  if (!cond) throw new Error(msg)
}
const text = (t, o = {}) => page.getByText(t, o).first()
const seen = (t, timeout = 8000, o = {}) => text(t, o).waitFor({ state: 'visible', timeout })
const btn = (name, o = {}) => page.getByRole('button', { name, exact: true, ...o })
const go = (view) => page.goto(`${BASE}/?v=${view}`, { waitUntil: 'load' }).then(() => page.locator('h1').first().waitFor({ timeout: 15000 }))
const nav = (label) => page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: label, exact: true }).click()
const confirmDialog = (name) => page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click()
async function download(clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), clickFn()])
  return readFileSync(await dl.path(), 'utf8')
}
const RULE_TYPES = ['json_schema', 'required_fields', 'min_array_items', 'file_manifest', 'sha256_match', 'file_format', 'expected_value', 'deadline', 'job_expiry', 'submission_metadata']

// ---------- Dashboard and navigation ----------
await check('F01', 'Dashboard renders with quick actions and sample labelling', async () => {
  await go('dashboard')
  for (const a of ['Evaluator configs', 'Scenario results', 'Conformance (model)', 'Regression status', 'Workspace health', 'Recent test activity', 'Recent changes']) await seen(a)
  for (const a of ['Build evaluator', 'Run scenarios', 'Inspect job', 'Verify evidence']) await seen(a)
  await seen('SAMPLE', 5000, { exact: true })
  await page.waitForFunction(() => /Arc Testnet (connected|RPC unreachable)/.test(document.body.innerText), null, { timeout: 25000 })
  const net = (await page.getByText(/Arc Testnet (connected|RPC unreachable)/).first().innerText()).trim()
  ok(/connected/.test(net), `network status: ${net}`)
  await page.screenshot({ path: `${OUT}/screenshots/overview.jpg`, type: 'jpeg', quality: 60, fullPage: true })
  return net
})
await check('F02', 'Sidebar navigation reaches all 9 pages', async () => {
  const map = [['Overview', 'Overview'], ['Evaluator Studio', 'Evaluator Studio'], ['Scenario Lab', 'Scenario Lab'], ['Contract Inspector', 'Contract Inspector'], ['Conformance Center', 'Conformance Center'], ['Evidence Vault', 'Evidence Vault'], ['Regression History', 'Regression History'], ['Documentation', 'Documentation'], ['Settings', 'Settings']]
  for (const [label, h1] of map) {
    await nav(label)
    ok((await page.locator('h1').first().innerText()).trim() === h1, `h1 for ${label}`)
  }
})

// ---------- Evaluator Studio ----------
await check('F03', 'Studio: duplicate evaluator creates an editable copy', async () => {
  await nav('Evaluator Studio')
  await btn('Duplicate').click()
  await seen('API Research Report (sample) (copy)')
})
await check('F04', 'Studio: all 10 rule types can be added and render a form', async () => {
  const before = await page.locator('button[aria-label^="Delete rule"]').count()
  for (const t of RULE_TYPES) {
    await page.getByLabel('Add a rule').selectOption(t)
    await btn('Add rule').click()
  }
  const after = await page.locator('button[aria-label^="Delete rule"]').count()
  ok(after === before + 10, `rule count ${before} -> ${after}`)
  await page.screenshot({ path: `${OUT}/screenshots/studio-rules.jpg`, type: 'jpeg', quality: 60, fullPage: true })
})
await check('F05', 'Studio: preview validates the draft and Save creates version 2', async () => {
  await seen('Valid', 5000, { exact: true })
  await btn('Save changes').click()
  await seen('Saved', 5000, { exact: true })
  await page.getByRole('tab', { name: 'Versions' }).click()
  await seen('v2', 5000, { exact: true })
})
await check('F06', 'Studio: version diff lists the 10 added rules', async () => {
  const added = await page.getByText('ADDED', { exact: true }).count()
  ok(added === 10, `ADDED count ${added}`)
})
await check('F07', 'Studio: quick evaluation of the sample evaluator returns a verdict', async () => {
  await page.locator('button.card', { hasText: 'API Research Report (sample)' }).filter({ hasNotText: '(copy)' }).first().click()
  await page.getByRole('tab', { name: 'Test' }).click()
  await btn('Evaluate').click()
  await seen('Verdict:')
  ok((await page.getByText('Verdict:').first().innerText()).includes('complete'), 'valid report should complete')
})
await check('F08', 'Studio: export downloads valid evaluator JSON', async () => {
  const body = await download(() => btn('Export').click())
  const j = JSON.parse(body)
  ok(Array.isArray(j.rules) && j.rules.length === 7, 'sample has 7 rules')
  globalThis.__exported = body
})
await check('F09', 'Studio: invalid import is rejected, valid import adds an evaluator', async () => {
  await btn('Import').click()
  await page.getByPlaceholder('…or paste evaluator JSON here').fill('not json')
  await btn('Validate and import').click()
  await seen('Not valid JSON')
  await page.getByPlaceholder('…or paste evaluator JSON here').fill(JSON.stringify({ id: 'x', name: 'bad', version: 1, createdAt: '', updatedAt: '', rules: [] }))
  await btn('Validate and import').click()
  await seen('Not a valid evaluator configuration')
  await page.getByPlaceholder('…or paste evaluator JSON here').fill(globalThis.__exported)
  await btn('Validate and import').click()
  await seen('Imported')
})
await check('F10', 'Studio: blank evaluator can be created and deleted', async () => {
  await btn('New').click()
  await seen('Untitled evaluator')
  await page.getByRole('button', { name: 'Delete evaluator' }).click()
  await confirmDialog('Delete evaluator')
  await page.waitForTimeout(300)
  ok((await page.getByText('Untitled evaluator').count()) === 0, 'blank evaluator still listed')
})

// ---------- Simulation Lab ----------
await check('F11', 'Lab: all 12 scenarios execute and pass for the sample evaluator', async () => {
  await nav('Scenario Lab')
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (v1)' })
  ok((await page.getByText(/^Not run ·/).count()) === 12, 'expected 12 not-run rows')
  await btn('Run suite').click()
  await page.waitForFunction(() => !/Not run ·/.test(document.body.innerText) && /Finished: 12 passed/.test(document.body.innerText), null, { timeout: 20000 })
  const fails = await page.getByText(/^Failed ·/).count()
  ok(fails === 0, `${fails} failing scenarios`)
  await page.screenshot({ path: `${OUT}/screenshots/lab-results.jpg`, type: 'jpeg', quality: 60, fullPage: true })
})
await check('F12', 'Lab: a failing scenario shows per-rule results and the failure reason', async () => {
  await page.getByRole('button', { name: /05 Incorrect SHA-256 hash/ }).click()
  await seen('Individual rule results')
  await seen('Declared SHA-256 matches deliverable')
})
await check('F13a', 'Lab: with a changed evaluator the same scenarios fail (results are computed, not fixed)', async () => {
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (copy) (v2)' })
  await btn('Run suite').click()
  await page.waitForFunction(() => /Finished: \d+ passed, [1-9]\d* failed/.test(document.body.innerText), null, { timeout: 20000 })
  return `${await page.getByText(/^Failed ·/).count()} of 12 scenarios failing with the changed evaluator`
})
await check('F13c', 'Lab: a failing scenario opens the Failure debugger, built from the real result', async () => {
  await page.locator('button', { hasText: /^.*Failed ·/ }).first().click()
  await seen('Failure debugger')
  await seen('The rule says:')
})
await check('F13b', 'Lab: switching back to the sample evaluator makes all scenarios pass again', async () => {
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (v1)' })
  await btn('Run suite').click()
  await page.waitForFunction(() => (document.body.innerText.match(/Passed ·/g) ?? []).length === 12 && !/Failed ·/.test(document.body.innerText), null, { timeout: 20000 })
})
await check('F14', 'Lab: custom test create, edit, duplicate, delete', async () => {
  await btn('New scenario').click()
  await page.getByLabel('Name').fill('QA custom test')
  await btn('Save test case', { exact: false }).click()
  await seen('QA custom test')
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await seen('QA custom test (copy)')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Name').fill('QA edited copy')
  await btn('Save test case', { exact: false }).click()
  await seen('QA edited copy')
  await page.getByRole('button', { name: 'Delete test' }).click()
  await confirmDialog('Delete scenario')
  await page.waitForTimeout(300)
  ok((await page.getByText('QA edited copy').count()) === 0, 'edited copy not deleted')
})
await check('F15', 'Lab: JSON, JUnit and Markdown exports', async () => {
  const j = JSON.parse(await download(() => btn('JSON').click()))
  ok(j.results.length >= 12, 'json results')
  const x = await download(() => btn('JUnit').click())
  ok(x.includes('<testsuite') && x.includes('tests="'), 'junit xml')
  const m = await download(() => btn('Markdown').click())
  ok(m.includes('# ArcPilot test report'), 'markdown report')
})

// ---------- Evidence ----------
await check('F16', 'Evidence: generate from a result, verify, export', async () => {
  await nav('Scenario Lab')
  await page.getByRole('button', { name: /01 Valid submission/ }).click()
  await page.getByRole('button', { name: 'Run scenario', exact: true }).click()
  await btn('Generate evidence bundle', { exact: false }).click()
  await nav('Evidence Vault')
  await seen('Integrity verified')
  const body = await download(() => btn('JSON', { exact: false }).click())
  globalThis.__bundle = body
  ok(JSON.parse(body).integrity.hash.length === 64, 'integrity hash')
})
await check('F17', 'Evidence: tampered import is flagged, schema-invalid import is rejected', async () => {
  const tampered = JSON.parse(globalThis.__bundle)
  tampered.verdictReason = 'edited after the fact'
  await btn('Import bundle', { exact: false }).click()
  await page.getByPlaceholder('…or paste an evidence bundle JSON').fill(JSON.stringify(tampered))
  await btn('Validate and import').click()
  await seen('Integrity check FAILED')
  await btn('Import bundle', { exact: false }).click()
  await page.getByPlaceholder('…or paste an evidence bundle JSON').fill('{"nope":true}')
  await btn('Validate and import').click()
  await seen('Not a valid evidence bundle')
})
await check('F18', 'Evidence: untampered re-import verifies and deliverable check detects a mismatch', async () => {
  await page.getByPlaceholder('…or paste an evidence bundle JSON').fill(globalThis.__bundle)
  await btn('Validate and import').click()
  await seen('Integrity verified')
  await page.getByLabel('Paste the deliverable exactly as submitted', { exact: false }).fill('abc')
  await seen('do NOT match')
})

// ---------- Reports ----------
await check('F19', 'Reports: run suite, set baseline, regression appears after the evaluator changes', async () => {
  await nav('Regression History')
  await btn('Run suite now').first().click()
  await seen('Total tests')
  await btn('Set as baseline', { exact: false }).click()
  await nav('Scenario Lab')
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (copy) (v2)' })
  await nav('Regression History')
  await btn('Run suite now').first().click()
  await page.waitForFunction(() => /[1-9]\d* regression\(s\)/.test(document.body.innerText), null, { timeout: 10000 })
  await page.screenshot({ path: `${OUT}/screenshots/reports-regression.jpg`, type: 'jpeg', quality: 60, fullPage: true })
  return (await page.getByText(/\d+ regression\(s\)/).first().innerText())
})

// ---------- Conformance ----------
await check('F20', 'Conformance: matrix passes, filters and custom case work', async () => {
  await nav('Conformance Center')
  await seen('Draft standard versus Arc reference behaviour')
  await page.getByLabel('Filter by status').selectOption('different')
  const diffRows = await page.locator('tbody tr').count()
  ok(diffRows >= 7, `different rows ${diffRows}`)
  await page.screenshot({ path: `${OUT}/screenshots/conformance-matrix.jpg`, type: 'jpeg', quality: 60, fullPage: true })
  await page.getByRole('tab', { name: /Model cases/ }).click()
  await seen('Passing')
  await page.getByLabel('Status').selectOption('FAIL')
  await seen('No cases match these filters.')
  await page.getByLabel('Status').selectOption('all')
  await btn('Custom case').click()
  await btn('Save case').click()
  await page.getByLabel('Search', { exact: true }).fill('Custom case')
  await seen('custom', 5000, { exact: false })
})
await check('F21', 'Conformance: on-chain tab asks for an inspected job first', async () => {
  await page.getByRole('tab', { name: /On-chain probes/ }).click()
  await seen('Inspect a real job first')
})

// ---------- Job Inspector (live Arc Testnet reads) ----------
await check('F22', 'Inspector: input validation errors', async () => {
  await nav('Contract Inspector')
  await page.getByPlaceholder('0x…').fill('0x123')
  await page.getByPlaceholder('1', { exact: true }).fill('1')
  await btn('Inspect job').click()
  await seen('Enter a valid 0x contract address.')
  await page.getByPlaceholder('0x…').fill('0x0747EEf0706327138c69792bF28Cd525089e4583')
  await page.getByPlaceholder('1', { exact: true }).fill('abc')
  await btn('Inspect job').click()
  await seen('Job ID must be a non-negative integer.')
})
await check('F23', 'Inspector: nonexistent job and wrong contract are reported clearly', async () => {
  await page.getByPlaceholder('1', { exact: true }).fill('99999999')
  await btn('Inspect job').click()
  await seen('does not exist on this contract', 30000)
  await page.getByPlaceholder('0x…').fill('0x3600000000000000000000000000000000000000')
  await page.getByPlaceholder('1', { exact: true }).fill('1')
  await btn('Inspect job').click()
  await seen('Could not read this job', 30000)
})
await check('F24', 'Inspector: reads a real job and its events from Arc Testnet', async () => {
  await page.getByPlaceholder('0x…').fill('0x0747EEf0706327138c69792bF28Cd525089e4583')
  await page.getByPlaceholder('1', { exact: true }).fill('196940')
  // Job 196940 was created between blocks 79,212,653 and 79,232,653 (seen when this test was written). Size the lookback
  // from the live head so the test keeps working as the chain moves on, instead of relying on a fixed 50,000 blocks.
  const head = BigInt((await (await fetch('https://rpc.testnet.arc.io', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' })).json()).result)
  await btn('Show scan options').click()
  await page.getByLabel('Event lookback (blocks)').fill(String(head - 79_210_000n + 2000n))
  await btn('Inspect job').click()
  await seen('Job #196940', 45000)
  await seen('LIVE CHAIN DATA', 5000, { exact: true })
  await seen('Verified implementation', 15000, { exact: true })
  // The job is older than the default 50,000-block lookback once the chain has moved on: the UI must say so and offer to scan further.
  await page.waitForFunction(() => /JobCompleted|No events were found in the scanned range/.test(document.body.innerText), null, { timeout: 90000 })
  if (await page.getByText('No events were found in the scanned range').isVisible()) {
    await page.screenshot({ path: `${OUT}/screenshots/inspector-older-job.jpg`, type: 'jpeg', quality: 60, fullPage: true })
    await btn('Scan 10 times further back').click()
  }
  await seen('JobCompleted', 240000, { exact: true })
  await page.screenshot({ path: `${OUT}/screenshots/inspector-live.jpg`, type: 'jpeg', quality: 60, fullPage: true })
})
await check('F25', 'Conformance: on-chain probes run against the real contract (eth_call only)', async () => {
  await nav('Conformance Center')
  await page.getByRole('tab', { name: /On-chain probes/ }).click()
  // The public RPC rate-limits. The UI must never report agreement when probes failed, so INCOMPLETE is a legitimate
  // intermediate result: probe again (up to 3 times) and record how many attempts it took. Only a full result passes.
  const finalVerdict = /MODEL AND CONTRACT AGREE|DIFFERENCE\(S\) FOUND|INCOMPLETE/
  let verdict = ''
  let attempts = 0
  for (; attempts < 3; attempts++) {
    if (attempts > 0) await page.waitForTimeout(15000)
    await btn('Probe every role and action', { exact: false }).click()
    await page.waitForFunction((src) => new RegExp(src).test(document.body.innerText) && !document.body.innerText.includes('PROBING'), finalVerdict.source, { timeout: 180000 })
    verdict = await page.getByText(finalVerdict).first().innerText()
    if (!/INCOMPLETE/.test(verdict)) break
  }
  const rows = await page.locator('tbody tr').count()
  ok(rows >= 20, `only ${rows} probe rows`)
  ok(!/INCOMPLETE/.test(verdict), `still ${verdict} after ${attempts + 1} attempts: the public RPC was rate-limiting`)
  await page.screenshot({ path: `${OUT}/screenshots/conformance-onchain.jpg`, type: 'jpeg', quality: 60, fullPage: true })
  return `${rows} rows, ${verdict}, ${attempts + 1} attempt(s)`
})
await check('F25b', 'Conformance: the terminal-job notice explains why agreement is weak', async () => {
  await seen('This job is in a terminal state')
})
await check('F29', 'Conformance: the Arc reference profile passes every case it is checked against', async () => {
  await nav('Conformance Center')
  await page.getByRole('tab', { name: /Model cases/ }).click()
  await page.getByLabel('Model profile').selectOption('arc-reference')
  await seen('observed in the verified Arc reference implementation')
  const failing = await page.locator('text=Failing').first().locator('xpath=following-sibling::*[1]').innerText()
  ok(failing.trim() === '0', `failing count ${failing}`)
  await page.getByLabel('Model profile').selectOption('draft')
})
await check('F30', 'Evidence: signature panel and comparison with the inspected onchain job', async () => {
  await nav('Evidence Vault')
  await page.getByRole('tab', { name: 'Signature and chain' }).click()
  const missing = []
  for (const t of ['UNSIGNED', 'Compare with an onchain job', 'MISMATCH', 'This bundle contradicts the chain']) {
    if (!(await page.getByText(t, { exact: t === 'UNSIGNED' || t === 'MISMATCH' }).first().waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false))) missing.push(t)
  }
  ok(missing.length === 0, `not visible: ${missing.join(', ')}`)
  ok(await btn('Sign with connected wallet').isDisabled(), 'sign button should be disabled without a wallet')
  await page.screenshot({ path: `${OUT}/screenshots/evidence-binding.jpg`, type: 'jpeg', quality: 60, fullPage: true })
})

// ---------- Theme, persistence, docs ----------
await check('F26', 'Theme toggle switches dark and light', async () => {
  const before = await page.evaluate(() => document.documentElement.dataset.theme)
  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
  const after = await page.evaluate(() => document.documentElement.dataset.theme)
  ok(before !== after, `${before} -> ${after}`)
  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
})
await check('F27', 'Data persists across a reload', async () => {
  await page.reload()
  await nav('Evaluator Studio')
  await seen('API Research Report (sample) (copy)')
})
await check('F28', 'Docs: all topics render, search finds text, and the known-gaps table lists 8 differences', async () => {
  await nav('Documentation')
  for (const t of ['Getting started', 'Evaluators', 'Scenarios', 'Contracts', 'Evidence', 'Conformance', 'CLI and SDK', 'GitHub Actions', 'Security and limits', 'Roadmap']) {
    await page.getByRole('navigation', { name: 'Topics' }).getByRole('button', { name: t, exact: true }).click()
    await page.getByRole('heading', { name: t, level: 2 }).first().waitFor({ timeout: 5000 })
  }
  await page.getByRole('navigation', { name: 'Topics' }).getByRole('button', { name: 'Contracts', exact: true }).click()
  const rows = await page.locator('tbody tr').count()
  ok(rows === 8, `rows ${rows}`)
  await page.getByLabel('Search the documentation').fill('catastrophic')
  await seen('mention')
  await page.getByLabel('Search the documentation').fill('zzzzqq')
  await seen('Nothing in the documentation matches')
  await page.getByLabel('Search the documentation').fill('')
})
await check('F31', 'Command palette: Ctrl+K opens it, search finds a scenario, Enter opens it, Escape closes it', async () => {
  await go('dashboard')
  await page.keyboard.press('Control+K')
  await page.getByRole('dialog', { name: 'Command palette' }).waitFor({ timeout: 5000 })
  await page.keyboard.type('late submission')
  await page.getByRole('option', { name: /06 Late submission/ }).waitFor({ timeout: 5000 })
  await page.keyboard.press('Enter')
  await page.locator('h1', { hasText: 'Scenario Lab' }).waitFor({ timeout: 8000 })
  await page.getByRole('heading', { name: '06 Late submission', level: 2 }).waitFor({ timeout: 5000 })
  await page.keyboard.press('Control+K')
  await page.getByRole('dialog', { name: 'Command palette' }).waitFor({ timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'Command palette' }).waitFor({ state: 'detached', timeout: 5000 })
})
await check('F32', 'Settings: rename workspace, backup downloads valid JSON, destructive actions ask first', async () => {
  await nav('Settings')
  await page.getByLabel(/Workspace name/).fill('QA bench')
  await btn('Save').click()
  await page.getByRole('button', { name: /QA bench/ }).first().waitFor({ timeout: 5000 })
  await page.getByRole('tab', { name: 'Local data' }).click()
  const body = await download(() => btn('Export backup', { exact: false }).click())
  const j = JSON.parse(body)
  ok(Array.isArray(j.configs) && j.configs.length >= 1 && j.settings.workspaceName === 'QA bench', 'backup content')
  const before = await page.getByText('Evidence bundles').locator('xpath=following-sibling::td[1]').innerText()
  await btn('Delete evidence bundles').click()
  await page.getByRole('alertdialog').waitFor({ timeout: 5000 })
  await confirmDialog('Cancel')
  ok((await page.getByText('Evidence bundles').locator('xpath=following-sibling::td[1]').innerText()) === before, 'cancelling must keep the data')
  await btn('Delete evidence bundles').click()
  await confirmDialog('Delete')
  await page.waitForFunction(() => /Evidence bundles\s+0/.test(document.body.innerText), null, { timeout: 5000 })
})
await check('F34', 'Conformance matrix: upgrade check reads the proxy and reports the implementation is unchanged', async () => {
  await nav('Conformance Center')
  await btn('Check for upgrade now').click()
  await seen('still points at the implementation these rows were checked against', 40000)
})
await check('F35', 'Settings: a custom RPC must be https, and can be reset', async () => {
  await nav('Settings')
  await page.getByRole('tab', { name: 'Network' }).click()
  await page.getByPlaceholder(/leave empty for the default/).fill('http://example.org/rpc')
  ok(await page.getByRole('button', { name: 'Save', exact: true }).first().isDisabled(), 'plain http must not be saveable')
  await page.getByPlaceholder(/leave empty for the default/).fill('')
})
await check('F36', 'Scenario Lab: all 33 adversarial scenarios run through the real evaluator and behave as documented', async () => {
  await nav('Scenario Lab')
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (v1)' })
  await page.getByRole('group', { name: 'Filter scenarios' }).getByRole('button', { name: 'Adversarial', exact: true }).click()
  await btn('Run adversarial').click()
  await page.waitForFunction(() => (document.body.innerText.match(/Passed ·/g) ?? []).length >= 33, null, { timeout: 60000 })
  ok(!(await page.getByText(/^Failed ·/).count()), 'no adversarial scenario may fail')
  await seen('Blind spot')
})
await check('F37', 'Evaluator Studio: the plain-English list states the enforced rules', async () => {
  await nav('Evaluator Studio')
  await seen('In plain English')
  await seen('at least 3 items')
  await seen('Items are counted, not read')
})
await check('F38', 'Overview: Load demo workspace asks first, then adds a real run, a baseline and an evidence bundle', async () => {
  await nav('Overview')
  await page.getByRole('button', { name: /Load demo workspace/ }).click()
  const dlg = page.getByRole('alertdialog')
  await dlg.waitFor()
  ok(/SAMPLE data/.test(await dlg.innerText()), 'the dialog must say the data is SAMPLE')
  await dlg.getByRole('button', { name: 'Load demo' }).click()
  await seen('Demo loaded', 20000)
  await nav('Regression History')
  await seen('BASELINE', 10000).catch(() => seen('Baseline', 5000))
})
await check('F42', 'Evidence Vault: missing, corrupted and verified files are told apart', async () => {
  const { createHash } = await import('node:crypto')
  const sha = (t) => createHash('sha256').update(t).digest('hex')
  await nav('Evidence Vault')
  await page.getByRole('tab', { name: 'Files' }).click()
  const manifest = JSON.stringify({ title: 'files', files: [{ path: 'a.txt', sha256: sha('AAA') }, { path: 'b.txt', sha256: sha('BBB') }, { path: 'c.txt', sha256: sha('CCC') }] })
  await page.locator('textarea').first().fill(manifest)
  await page.getByLabel('Choose the files to check').setInputFiles([
    { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('AAA') },
    { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('BBB-changed') },
    { name: 'extra.md', mimeType: 'text/plain', buffer: Buffer.from('x') },
  ])
  await btn('Check files').click()
  await seen('PROBLEMS FOUND')
  const text = await page.locator('table.tbl').last().innerText()
  ok(/a\.txt\s+VERIFIED/i.test(text), 'a.txt should be verified: ' + text)
  ok(/b\.txt\s+CORRUPTED/i.test(text), 'b.txt should be corrupted')
  ok(/c\.txt\s+MISSING/i.test(text), 'c.txt should be missing')
  ok(/extra\.md\s+UNEXPECTED/i.test(text), 'extra.md should be unexpected')
  await page.getByLabel('Choose the files to check').setInputFiles([
    { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('AAA') },
    { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('BBB') },
    { name: 'c.txt', mimeType: 'text/plain', buffer: Buffer.from('CCC') },
  ])
  await btn('Check files').click()
  await seen('ALL LISTED FILES VERIFIED')
})
await check('F43', 'Evidence Vault: verification report and share-safe report download with the right content', async () => {
  await nav('Evidence Vault')
  await page.getByRole('tab', { name: 'Reports to share' }).click()
  const full = JSON.parse(await download(() => page.getByRole('button', { name: 'JSON', exact: true }).nth(1).click()))
  ok(full.schema === 'arcpilot.verification-report/1' && Array.isArray(full.checks) && full.integrity && 'matches' in full.integrity, 'verification report shape')
  ok(full.files && full.files.counts, 'the file check that was just run should be included in the report')
  const md = await download(() => page.getByRole('button', { name: 'Markdown' }).last().click())
  ok(/What was removed from this copy/.test(md) && /shareable/i.test(md), 'share report markdown')
  ok(!/0x[0-9a-fA-F]{40}\b/.test(md), 'the share-safe report must not contain an address by default')
})
await check('F39', 'Studio: Coverage, Compare and Registry tabs render for the active evaluator', async () => {
  await nav('Evaluator Studio')
  for (const [tab, marker] of [['Coverage', 'Rule types used'], ['Compare', 'Evaluator A'], ['Registry', 'What the registry is for']]) {
    await page.getByRole('tab', { name: tab }).click()
    await seen(marker)
  }
})
await check('F40', 'Deployment Lab and History open without a wallet, explain why deploy is disabled, and the history starts empty', async () => {
  await nav('Contract Deployment Lab')
  await seen('Testnet only, never automatic')
  await seen('Connect a wallet.')
  ok(await btn('Review and deploy').isDisabled(), 'deploy must be disabled without a wallet')
  await nav('Deployment History')
  await seen('No deployments yet')
})
await check('F33', 'Sidebar collapses to icons, remembers it, and expands again', async () => {
  await go('dashboard')
  const side = page.locator('aside[aria-label="Primary"]')
  const widthIs = (test) => page.waitForFunction((src) => new Function('w', `return ${src}`)(document.querySelector('aside[aria-label="Primary"]').getBoundingClientRect().width), test, { timeout: 4000 })
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await widthIs('w < 100').catch(async () => { throw new Error(`collapsed width ${(await side.boundingBox()).width}`) })
  await page.reload()
  await page.locator('h1').first().waitFor()
  await widthIs('w < 100').catch(() => { throw new Error('collapsed state was not remembered') })
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await widthIs('w > 200').catch(() => { throw new Error('did not expand') })
})

// ---------- Layout matrix ----------
const VIEWS = ['dashboard', 'studio', 'lab', 'inspector', 'conformance', 'evidence', 'reports', 'deploy', 'deployments', 'docs', 'settings']
const VPS = [['mobile', 375, 812], ['tablet', 768, 1024], ['desktop', 1440, 900]]
for (const theme of ['dark', 'light']) {
  const cur = await page.evaluate(() => document.documentElement.dataset.theme)
  if (cur !== theme) await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
  for (const [name, w, h] of VPS) {
    await page.setViewportSize({ width: w, height: h })
    for (const v of VIEWS) {
      await check(`L-${theme}-${name}-${v}`, `Layout ${theme} ${name} ${v}: no horizontal page overflow`, async () => {
        await go(v)
        await page.waitForTimeout(150)
        const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
        if (v === 'dashboard' || v === 'lab') await page.screenshot({ path: `${OUT}/screenshots/${name}-${theme}-${v}.jpg`, type: 'jpeg', quality: 55 })
        if (o.sw > o.iw + 1) {
          const culprits = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth + 1 && r.width > 0 && !e.closest('table, [role=dialog], [role=alertdialog]') && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*="fixed"]') }).slice(0, 6).map((e) => `${e.tagName}.${String(e.className).slice(0, 50)} left=${Math.round(e.getBoundingClientRect().left)} w=${Math.round(e.getBoundingClientRect().width)} "${(e.textContent ?? '').slice(0, 24)}"`))
          ok(false, `scrollWidth ${o.sw} > viewport ${o.iw}: ${culprits.join(' | ')}`)
        }
      })
    }
  }
}
await check('L-mobile-menu', 'Mobile: sidebar is hidden until the menu button is used', async () => {
  await page.setViewportSize({ width: 375, height: 812 })
  await go('dashboard')
  ok(!(await page.locator('aside[aria-label="Primary"]').isVisible()), 'sidebar visible at 375px')
  await page.getByRole('button', { name: 'Toggle menu' }).click()
  ok(await page.locator('aside[aria-label="Primary"]').isVisible(), 'sidebar did not open')
  await nav('Documentation')
  ok(!(await page.locator('aside[aria-label="Primary"]').isVisible()), 'sidebar stayed open after navigation')
})

const real = consoleErrors.filter((e) => !/fonts\.(googleapis|gstatic)|net::ERR_|Failed to load resource/.test(e))
await check('F99', 'No uncaught page errors or app console errors during the run', async () => {
  ok(pageErrors.length === 0, `pageerrors: ${pageErrors.join(' | ')}`)
  ok(real.length === 0, `console errors: ${real.join(' | ')}`)
  return `${consoleErrors.length} console errors total, ${consoleErrors.length - real.length} ignored (network/font)`
})

await browser.close()
const failed = results.filter((r) => r.status === 'FAIL')
writeFileSync(`${OUT}/e2e-results.json`, JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, consoleErrors, pageErrors, results }, null, 2))
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
