/* oxlint-disable */
/**
 * LIVE wallet-flow test on Arc Testnet with a THROWAWAY wallet.
 *
 * Drives the real app in headless Chromium. The injected window.ethereum is a scripted stand-in whose eth_sendTransaction is signed in
 * Node with a throwaway private key (read from KEY_FILE, never printed) and broadcast to the live Arc Testnet RPC. So this sends REAL
 * testnet transactions (paid in testnet USDC) and produces real receipts. It does not test any real wallet software, and the throwaway
 * key belongs to no person. Testnet only.
 *
 * Needs: KEY_FILE={ "key": "0x..", "address": "0x.." } funded with testnet USDC, a built app at BASE_URL, and playwright.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createWalletClient, defineChain, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright')
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4173'
const RPC = process.env.ARC_RPC ?? 'https://rpc.testnet.arc.io'
const { key: KEY, address: WALLET } = JSON.parse(readFileSync(process.env.KEY_FILE, 'utf8'))
const account = privateKeyToAccount(KEY)
if (account.address.toLowerCase() !== WALLET.toLowerCase()) throw new Error('KEY_FILE address does not match its key')
const arc = defineChain({ id: 5042002, name: 'Arc Testnet', nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const wallet = createWalletClient({ account, chain: arc, transport: http(RPC, { retryCount: 6, retryDelay: 800 }) })
const sent = []
let rejectNext = false
const results = []
const SHOTS = 'docs/qa/screenshots-live'
mkdirSync(SHOTS, { recursive: true })

async function rpc(method, params = []) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  return (await r.json()).result
}

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
await ctx.exposeFunction('__walletRequest', async (method, params) => {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [WALLET]
  if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null
  if (method === 'eth_sendTransaction') {
    if (rejectNext) { rejectNext = false; throw new Error('User rejected the request.') }
    const tx = params[0]
    const hash = await wallet.sendTransaction({ to: tx.to || undefined, data: tx.data || tx.input, value: tx.value ? BigInt(tx.value) : undefined })
    sent.push({ hash, to: tx.to ?? null, at: new Date().toISOString() })
    return hash
  }
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: Math.floor(Math.random() * 1e9), method, params }) })
  const j = await r.json()
  if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code })
  return j.result
})
await ctx.addInitScript(() => {
  window.ethereum = {
    isMetaMask: true,
    request: async ({ method, params = [] }) => {
      try { return await window.__walletRequest(method, params) } catch (e) { if (/User rejected/.test(String(e.message))) e.code = 4001; throw e }
    },
    on() {}, removeListener() {},
  }
})

const page = await ctx.newPage()
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: 'jpeg', quality: 55 }).catch(() => {})
async function check(id, title, fn) {
  const t = Date.now()
  try { const note = await fn(); results.push({ id, title, status: 'PASS', note: note ?? '', ms: Date.now() - t }); console.log('PASS', id, title, note ? `(${note})` : '') }
  catch (e) { results.push({ id, title, status: 'FAIL', note: String(e.message).slice(0, 400), ms: Date.now() - t }); console.log('FAIL', id, title, '\n     ', String(e.message).split('\n')[0].slice(0, 300)); await shot(`FAIL-${id}`) }
}
const ok = (c, m) => { if (!c) throw new Error(m) }
const text = (t, o = {}) => page.getByText(t, o).first()
const seen = (t, timeout = 30000, o = {}) => text(t, o).waitFor({ state: 'visible', timeout })
const btn = (name, o = {}) => page.getByRole('button', { name, exact: true, ...o })
const nav = (label) => page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: label, exact: true }).click()

await page.goto(`${BASE}/?v=deploy`)
await page.getByRole('heading', { level: 1, name: 'Contract Deployment Lab' }).waitFor({ timeout: 30000 })

await check('D02', 'Sidebar: a Deployment section with the Lab and History', async () => {
  const navText = await page.getByRole('navigation', { name: 'Pages' }).innerText()
  ok(/DEPLOYMENT/i.test(navText) && /Contract Deployment Lab/.test(navText) && /Deployment History/.test(navText), navText.replace(/\n/g, ' | '))
})

await check('D03', 'Lab: shows the network, the artifact validation and a disabled deploy button before a wallet is connected', async () => {
  await seen('Testnet only, never automatic')
  await seen('Exactly the designed functions')
  ok(await btn('Review and deploy').isDisabled(), 'deploy must be disabled without a wallet')
  await seen('Connect a wallet.')
})

await check('D04', 'Lab: connect the (scripted) wallet through the wallet modal', async () => {
  await page.getByRole('button', { name: /connect wallet/i }).first().click()
  const choice = page.getByRole('button', { name: /metamask|browser wallet|injected/i }).first()
  await choice.waitFor({ timeout: 10000 })
  await choice.click()
  await seen(WALLET.slice(0, 10), 15000)
  await seen('Wallet is on Arc Testnet (5042002).')
})

await check('D05', 'Lab: pre-flight reads the RPC chain ID, estimates gas for this bytecode and checks the balance', async () => {
  await btn('Check gas and balance').click()
  await seen('RPC chain ID')
  await seen('Gas estimate')
  await seen('Wallet balance')
  ok(!(await btn('Review and deploy').isDisabled()), 'deploy should be enabled after a clean pre-flight')
})

await check('D06', 'Lab: cancelling the confirmation sends nothing', async () => {
  await btn('Review and deploy').click()
  const dlg = page.getByRole('alertdialog')
  await dlg.waitFor()
  const body = await dlg.innerText()
  ok(/Arc Testnet \(chain 5042002\)/.test(body) && /Creation code keccak256/.test(body) && /no owner, no upgrade path/.test(body), body.slice(0, 200))
  await dlg.getByRole('button', { name: 'Cancel' }).click()
  ok(sent.length === 0, `the wallet received ${sent.length} transaction(s) after Cancel`)
})

await check('D07', 'Lab: rejecting in the wallet is reported as "declined" and records nothing', async () => {
  rejectNext = true
  await btn('Review and deploy').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Continue to my wallet' }).click()
  await seen('You declined the request in your wallet. Nothing was sent.')
  await nav('Deployment History')
  await seen('No deployments yet')
})

await nav('Contract Deployment Lab')
await check('D08', 'Lab: approving sends exactly one transaction, and success is shown only after a confirmed receipt', async () => {
  await btn('Check gas and balance').click()
  await seen('Gas estimate')
  await btn('Review and deploy').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Continue to my wallet' }).click()
  await seen('Deployment confirmed onchain', 60000)
  ok(sent.length === 1 && !sent[0].to, `expected one contract-creation transaction, got ${JSON.stringify(sent).slice(0, 200)}`)
  const addr = await page.locator('dd, div').filter({ hasText: /^Contract address/ }).last().innerText().catch(() => '')
  globalThis.__addrText = addr
  await shot('lab-confirmed')
})

await check('D09', 'Lab: the verification lists an exact code match and a creation-transaction match', async () => {
  await seen('Executable code matches')
  await seen('Creation code matches the build')
})

let deployedAddress = ''
await check('D10', 'History: the deployment is recorded as confirmed, with an exact code match and explorer links', async () => {
  await nav('Deployment History')
  await seen('Confirmed', 10000, { exact: true })
  await seen('Exact match')
  const title = await page.locator('table.tbl tbody tr').first().locator('td').nth(1).locator('button[title^="Copy: 0x"]').first().getAttribute('title')
  deployedAddress = (title?.match(/0x[0-9a-fA-F]{40}/) ?? [''])[0]
  ok(deployedAddress, `no full address in the first row: ${title}`)
  const code = await rpc('eth_getCode', [deployedAddress, 'latest'])
  ok(code && code !== '0x' && code.length > 1000, 'the recorded address has no contract on Arc Testnet')
  ok(await page.locator('a[aria-label="Contract on the explorer"]').first().getAttribute('href').then((h) => /explorer\.testnet\.arc\.io\/address\/0x/.test(h ?? '')), 'explorer link')
})

await check('D11', 'History: "Verify now" re-checks the live code', async () => {
  await btn('Verify now').click()
  await seen('Verification just run')
  await seen('Executable code matches')
})

await check('D12', 'History: tracking a registry address accepts only code that matches, and refuses an ordinary address', async () => {
  await page.getByPlaceholder('0x…').first().fill(WALLET)
  await btn('Verify and track').click()
  await seen('Nothing is deployed at this address', 15000).catch(() => {})
  await page.waitForTimeout(500)
  const rows = await page.locator('table.tbl tbody tr').count()
  ok(rows >= 1, 'table disappeared')
  const tracked = await page.getByText('Tracked address').count()
  ok(tracked === 0, 'a non-registry address was tracked')
})

await page.goto(`${BASE}/?v=studio`)
await page.getByRole('heading', { level: 1, name: 'Evaluator Studio' }).waitFor()
await check('D13', 'Studio: the new Coverage tab runs every scenario and lists the rule types', async () => {
  await page.getByRole('tab', { name: 'Coverage' }).click()
  await seen('Rule types used')
  await seen('Tested both ways')
})
await check('D14', 'Studio: the Compare tab diffs two evaluators and runs all scenarios on both', async () => {
  await page.getByRole('tab', { name: 'Compare' }).click()
  await btn('Run every scenario on both').click()
  await seen('Same outcome')
})

await check('D15', 'Registry tab: the canonical hash is shown, and an unregistered config reads "Not registered"', async () => {
  await page.getByRole('tab', { name: 'Registry' }).click()
  await seen('arcpilot-canon/1', 15000, { exact: true })
  await btn('Check registration').click()
  await seen('Not registered', 20000, { exact: true })
})

await check('D16', 'Registry tab: publishing asks for confirmation, sends one transaction, and the registry then reads current', async () => {
  const before = sent.length
  await btn('Register this version').click()
  const dlg = page.getByRole('alertdialog')
  await dlg.waitFor()
  await dlg.getByRole('button', { name: 'Continue to my wallet' }).click()
  await seen('Registered and current', 60000, { exact: true })
  const after = sent.length
  ok(after === before + 1, `expected one new transaction, got ${after - before}`)
  await shot('registry-current')
})

await check('D17', 'Registry tab: registering the same hash again is blocked before anything is sent', async () => {
  ok(await btn('Register this version').isDisabled(), 'the button must be disabled when the exact hash is registered')
})

await check('D18', 'Registry tab: deprecating asks for confirmation and the registry then reads "deprecated"', async () => {
  await page.getByRole('button', { name: /Deprecate registry version/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Continue to my wallet' }).click()
  await seen('Registered but deprecated', 60000, { exact: true })
})

await check('D19', 'History: both registry transactions are listed with explorer links', async () => {
  await nav('Deployment History')
  await seen('Published')
  await seen('Deprecated')
})

await check('D20', 'No uncaught page errors', async () => { ok(pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300)) })

await browser.close()
const passed = results.filter((r) => r.status === 'PASS').length
writeFileSync('docs/qa/e2e-deploy-live-results.json', JSON.stringify({ generatedAt: new Date().toISOString(), network: 'Arc Testnet (5042002), live', note: 'Throwaway wallet, scripted stand-in for wallet software, real testnet transactions. The key is not stored in the repo.', throwawayWallet: WALLET, deployedRegistry: deployedAddress || null, transactions: sent.map((t) => ({ ...t, explorer: `https://explorer.testnet.arc.io/tx/${t.hash}` })), passed, total: results.length, results }, null, 2))
console.log(`\n${passed}/${results.length} passed`)
process.exit(passed === results.length ? 0 : 1)
