# Deployment instructions (public testnet demo)

**Status: NOT DEPLOYED.** No hosting account (Netlify, Vercel or Hugging Face) was connected in this Arc Studio session, so no public deployment was made and no deployed URL has been verified. The steps below were validated against the local production build only.

ArcPilot is a static site. It needs no server, no database and no environment variables. It talks directly from the browser to the Arc Testnet public RPC.

## Gate before deploying

Do not deploy if any of these is true (all were false on 2026-12-25):

- `bun run check`, `bun run test` or `bunx vite build` fails.
- A Critical or High security finding other than R-1 is open (see `docs/qa/SECURITY-AUDIT.md`). R-1 (unsigned evidence) is accepted for a read-only demo as long as the Docs and this repo state it.
- The app can send transactions. It cannot.

## Option A: Arc Studio

1. Open the **Integrations** menu in the workbench header (or the **+** menu in the chat toolbar on mobile).
2. Choose **Connect Netlify**, **Connect Vercel** or **Connect Hugging Face** and authorise.
3. Ask Arc Studio to "deploy this".
4. Open the public URL and run the post-deploy checks below.

## Option B: any static host

```bash
bun install --frozen-lockfile
bun run check && bun run test
bunx vite build          # output in dist/
```

Upload `dist/`.

- Netlify / Vercel: build command `bunx vite build` (or `bun run build` if you add the script), publish directory `dist`. No rewrites are needed: views are chosen with the `?v=` query string, so every URL loads `index.html`.
- Hugging Face static Space: upload `dist/` contents; there is no SPA fallback and none is needed.

## Headers (recommended, not configured)

The app needs `script-src 'self' 'unsafe-eval'` because the JSON Schema engine compiles schemas with `new Function`, and `connect-src` for the RPC you use (`https://rpc.testnet.arc.io`) plus any custom RPC you allow, and `style-src`/`font-src` for Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`). Add `X-Content-Type-Options: nosniff` and `frame-ancestors` as suits your host. A CSP was not tested with this app, so test it before enforcing it.

## Post-deploy verification (do not skip)

1. Load the URL in a fresh private window.
2. Run the browser suite against it:
   ```bash
   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs BASE_URL=https://your-url node scripts/qa/e2e.mjs
   ```
   (Playwright is not a dependency: `bun add -d playwright && bunx playwright install chromium`, plus the system libraries Chromium needs.)
3. Confirm by hand: Dashboard shows "Arc Testnet connected", Simulation Lab **Run all** gives 12 of 12 passing, Job Inspector reads job 196940 on `0x0747EEf0706327138c69792bF28Cd525089e4583`.
4. Check the browser console for errors other than HTTP 429 from the public RPC.
5. Record the URL, date and result in `docs/RELEASE-CHECKLIST.md`.

## Do not

- Do not point the demo at mainnet or add transaction-sending features without a new review.
- Do not put keys or RPC tokens in `VITE_` variables: they are shipped to every visitor.
- Do not describe the demo as endorsed by, or affiliated with, Arc or Circle.
