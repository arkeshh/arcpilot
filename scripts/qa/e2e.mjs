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
const nav = (label) => page.locator('nav button', { hasText: label }).click()
async function download(clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), clickFn()])
  return readFileSync(await dl.path(), 'utf8')
}
const RULE_TYPES = ['json_schema', 'required_fields', 'min_array_items', 'file_manifest', 'sha256_match', 'file_format', 'expected_value', 'deadline', 'job_expiry', 'submission_metadata']

// ---------- Dashboard and navigation ----------
await check('F01', 'Dashboard renders with quick actions and sample labelling', async () => {
  await go('dashboard')
  await seen('Create evaluator')
  for (const a of ['Start simulation', 'Inspect a job', 'Run conformance tests', 'View evidence', 'Open documentation']) await seen(a)
  await seen('SAMPLE', 5000, { exact: true })
  await page.waitForFunction(() => /connected|unreachable/.test(document.querySelector('[role=status]')?.textContent ?? ''), null, { timeout: 25000 })
  const net = (await page.getByRole('status').first().innerText()).trim()
  ok(/connected/.test(net), `network status: ${net}`)
  return net
})
await check('F02', 'Sidebar navigation reaches all 8 views', async () => {
  const map = [['Evaluator Studio', 'Evaluator Studio'], ['Simulation Lab', 'Simulation Lab'], ['Job Inspector', 'ERC-8183 Job Inspector'], ['Conformance', 'Protocol State Machine Tester'], ['Evidence', 'Evidence Explorer'], ['Reports', 'Test Reports and Regression Testing'], ['Docs', 'Documentation'], ['Dashboard', 'ArcPilot']]
  for (const [label, h1] of map) {
    await nav(label)
    ok((await page.locator('h1').first().innerText()).includes(h1), `h1 for ${label}`)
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
  await page.getByRole('tab', { name: 'Preview and test' }).click()
  await seen('VALID')
  await btn('Save').click()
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
  await page.getByRole('tab', { name: 'Preview and test' }).click()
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
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Delete evaluator' }).click()
  await page.waitForTimeout(300)
  ok((await page.getByText('Untitled evaluator').count()) === 0, 'blank evaluator still listed')
})

// ---------- Simulation Lab ----------
await check('F11', 'Lab: all 12 scenarios execute and pass for the sample evaluator', async () => {
  await nav('Simulation Lab')
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (v1)' })
  ok((await page.getByText('NOT RUN', { exact: true }).count()) === 12, 'expected 12 not-run rows')
  await btn('Run all').click()
  await page.waitForFunction(() => !document.body.innerText.includes('NOT RUN'), null, { timeout: 15000 })
  const fails = await page.getByText('FAIL', { exact: true }).count()
  ok(fails === 0, `${fails} failing scenarios`)
  await page.screenshot({ path: `${OUT}/screenshots/lab-results.jpg`, type: 'jpeg', quality: 60, fullPage: true })
})
await check('F12', 'Lab: a failing scenario shows per-rule results and the failure reason', async () => {
  await page.getByRole('button', { name: '05 Incorrect SHA-256 hash' }).click()
  await seen('Individual rule results')
  await seen('Declared SHA-256 matches deliverable')
})
await check('F13a', 'Lab: with a changed evaluator the same scenarios fail (results are computed, not fixed)', async () => {
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (copy) (v2)' })
  await btn('Run all').click()
  await page.waitForFunction(() => document.querySelector('table.tbl').querySelectorAll('.badge-fail').length > 0, null, { timeout: 15000 }).catch(async () => {
    throw new Error(`no FAIL badge; select shows "${await page.getByLabel('Evaluator under test').evaluate((e) => e.options[e.selectedIndex].text)}", pass badges ${await page.locator('.badge-pass').count()}`)
  })
  return `${await page.locator('table.tbl').first().locator('.badge-fail').count()} of 12 scenarios failing with the changed evaluator`
})
await check('F13b', 'Lab: switching back to the sample evaluator makes all scenarios pass again', async () => {
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (v1)' })
  await btn('Run all').click()
  await page.waitForFunction(() => document.querySelector('table.tbl').querySelectorAll('.badge-fail').length === 0 && document.querySelector('table.tbl').querySelectorAll('.badge-pass').length === 12, null, { timeout: 15000 }).catch(async () => {
    throw new Error(`fail badges ${await page.locator('.badge-fail').count()}, pass badges ${await page.locator('.badge-pass').count()}`)
  })
})
await check('F14', 'Lab: custom test create, edit, duplicate, delete', async () => {
  await btn('New test').click()
  await page.getByLabel('Name').fill('QA custom test')
  await btn('Save test case', { exact: false }).click()
  await seen('QA custom test')
  await seen('CUSTOM', 5000, { exact: true })
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await seen('QA custom test (copy)')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Name').fill('QA edited copy')
  await btn('Save test case', { exact: false }).click()
  await seen('QA edited copy')
  await page.getByRole('button', { name: 'Delete test' }).click()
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
  await nav('Simulation Lab')
  await page.getByRole('button', { name: '01 Valid submission' }).click()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await btn('Generate evidence bundle', { exact: false }).click()
  await nav('Evidence')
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
  await nav('Reports')
  await btn('Run suite now').first().click()
  await seen('Total tests')
  await btn('Set as baseline', { exact: false }).click()
  await nav('Simulation Lab')
  await page.getByLabel('Evaluator under test').selectOption({ label: 'API Research Report (sample) (copy) (v2)' })
  await nav('Reports')
  await btn('Run suite now').first().click()
  await page.waitForFunction(() => /[1-9]\d* regression\(s\)/.test(document.body.innerText), null, { timeout: 10000 })
  await page.screenshot({ path: `${OUT}/screenshots/reports-regression.jpg`, type: 'jpeg', quality: 60, fullPage: true })
  return (await page.getByText(/\d+ regression\(s\)/).first().innerText())
})

// ---------- Conformance ----------
await check('F20', 'Conformance: matrix passes, filters and custom case work', async () => {
  await nav('Conformance')
  await seen('Passing')
  await page.getByLabel('Status').selectOption('FAIL')
  await seen('No cases match these filters.')
  await page.getByLabel('Status').selectOption('all')
  await btn('Custom case').click()
  await btn('Save case').click()
  await page.getByLabel('Search').fill('Custom case')
  await seen('custom', 5000, { exact: false })
})
await check('F21', 'Conformance: on-chain tab asks for an inspected job first', async () => {
  await page.getByRole('tab', { name: /On-chain verification/ }).click()
  await seen('Inspect a real job first')
})

// ---------- Job Inspector (live Arc Testnet reads) ----------
await check('F22', 'Inspector: input validation errors', async () => {
  await nav('Job Inspector')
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
  await page.getByLabel('Event lookback (blocks)').fill(String(head - 79_210_000n + 2000n))
  await btn('Inspect job').click()
  await seen('Job #196940', 45000)
  await seen('LIVE CHAIN DATA', 5000, { exact: true })
  // The job is older than the default 50,000-block lookback once the chain has moved on: the UI must say so and offer to scan further.
  await page.waitForFunction(() => /JobCompleted|No events for this job were found/.test(document.body.innerText), null, { timeout: 90000 })
  if (await page.getByText('No events for this job were found').isVisible()) {
    await page.screenshot({ path: `${OUT}/screenshots/inspector-older-job.jpg`, type: 'jpeg', quality: 60, fullPage: true })
    await btn('Scan 10 times further back').click()
  }
  await seen('JobCompleted', 240000, { exact: true })
  await page.screenshot({ path: `${OUT}/screenshots/inspector-live.jpg`, type: 'jpeg', quality: 60, fullPage: true })
})
await check('F25', 'Conformance: on-chain probes run against the real contract (eth_call only)', async () => {
  await nav('Conformance')
  await page.getByRole('tab', { name: /On-chain verification/ }).click()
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
  await nav('Conformance')
  await page.getByRole('tab', { name: /Local model/ }).click()
  await page.getByLabel('Model profile').selectOption('arc-reference')
  await seen('observed in the verified Arc reference implementation')
  const failing = await page.locator('text=Failing').first().locator('xpath=following-sibling::*[1]').innerText()
  ok(failing.trim() === '0', `failing count ${failing}`)
  await page.getByLabel('Model profile').selectOption('draft')
})
await check('F30', 'Evidence: signature panel and comparison with the inspected onchain job', async () => {
  await nav('Evidence')
  await seen('UNSIGNED')
  ok(await btn('Sign with connected wallet').isDisabled(), 'sign button should be disabled without a wallet')
  await seen('Compare with an onchain job')
  await seen('MISMATCH')
  await seen('This bundle contradicts the chain')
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
await check('F28', 'Docs: all tabs render and the known-gaps table lists 8 differences', async () => {
  await nav('Docs')
  for (const t of ['Getting started', 'Rule reference', 'SDK, CLI and CI', 'Known gaps', 'Security and limits', 'Roadmap']) {
    await page.getByRole('tab', { name: t }).click()
  }
  await page.getByRole('tab', { name: 'Known gaps' }).click()
  const rows = await page.locator('tbody tr').count()
  ok(rows === 8, `rows ${rows}`)
})

// ---------- Layout matrix ----------
const VIEWS = ['dashboard', 'studio', 'lab', 'inspector', 'conformance', 'evidence', 'reports', 'docs']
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
          const culprits = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && e.getBoundingClientRect().width > 0 && !e.closest('[class*="overflow-x-auto"],[class*="overflow-hidden"],aside')).slice(0, 4).map((e) => `${e.tagName}.${String(e.className).slice(0, 50)} ${Math.round(e.getBoundingClientRect().width)}w`))
          ok(false, `scrollWidth ${o.sw} > viewport ${o.iw}: ${culprits.join(' | ')}`)
        }
      })
    }
  }
}
await check('L-mobile-menu', 'Mobile: sidebar is hidden until the menu button is used', async () => {
  await page.setViewportSize({ width: 375, height: 812 })
  await go('dashboard')
  ok(!(await page.locator('aside').isVisible()), 'sidebar visible at 375px')
  await page.getByRole('button', { name: 'Toggle menu' }).click()
  ok(await page.locator('aside').isVisible(), 'sidebar did not open')
  await nav('Docs')
  ok(!(await page.locator('aside').isVisible()), 'sidebar stayed open after navigation')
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
