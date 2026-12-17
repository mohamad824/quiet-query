# DRAFT — public website hosting notes (do not host without Zul's approval)

Title (locked format):
linieee Shielded Safety Agent — BSC Token Safety Checks Routed Through the Nym Mixnet, Fail-Closed

## What must be served

The demo is static but not a single folder: `web/` imports `/src/*` and the
importmap loads `/node_modules/@nymproject/mix-fetch` + `mix-tunnel`
(including WASM/worker assets). Any static host must serve, from repo root:

- `/` → `web/index.html` (plus `web/app.js`, `web/style.css`)
- `/src/*` → shared engine
- `/node_modules/@nymproject/*` → mix-fetch/mix-tunnel dist files

`scripts/serve.mjs` is the reference implementation (path mapping + headers).

## Required headers

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp` (WASM/worker isolation;
  verified `crossOriginIsolated: true` in the browser proof)
- Correct MIME for `.wasm` (`application/wasm`)
- HTTPS (mixnet gateway websocket + secure context for WASM workers)

## CSP (already in web/index.html)

- `connect-src` includes `https://validator.nymtech.net` (gateway discovery),
  the two BSC RPC endpoints, Sourcify, ipify, and `wss:` (entry gateway).
- The `script-src` sha256 hash pins the inline importmap; recompute it if
  the importmap ever changes (browser proof caught this bug).

## Options (pick only on Zul's approval)

1. GitHub Pages from repo root with a small path-mapping shim — Pages cannot
   set COOP/COEP headers, so WASM worker isolation may break; test first.
2. Cloudflare Pages / Netlify / Vercel static with header config
   (`_headers` / `netlify.toml` / `vercel.json`) — COOP/COEP supported.
3. Self-host `node scripts/serve.mjs` behind HTTPS reverse proxy.

Verify after hosting with `scripts/browser-check.mjs` against the public
URL before announcing anything.
