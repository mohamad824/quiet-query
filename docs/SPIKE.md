# Mixnet spike — results as observed (17 Dec 2026)

Environment: Node v24.22.1, `@nymproject/mix-fetch` 3.1.2 (mix-tunnel 0.3.7),
BSC testnet RPC `https://data-seed-prebsc-1-s1.binance.org:8545` (chainId 97),
IP echo `https://api.ipify.org?format=json`. Read-only; no wallet/signature/funds.
Scripts: `scripts/spike.mjs` (run 1), `scripts/spike2.mjs` (run 2).

## Run 1 — default tunnel options: tunnel up, requests timed out

| Step | Result | Time |
|---|---|---|
| Direct IP echo | OK | 2,215 ms |
| Direct RPC eth_blockNumber | OK (0x8e13f41) | 15,134 ms |
| setupMixTunnel() default opts | OK, state ready, IPR connected | 43,513 ms |
| mixFetch IP echo | FAIL "operation timed out" | 24,059 ms |
| mixFetch RPC eth_blockNumber | FAIL "operation timed out" | 24,023 ms |
| mixFetch IP echo (retry) | FAIL "operation timed out" | 24,273 ms |

The gateway websocket opened and the IPR handshake completed, but no
application request completed within the SDK's ~24 s timeout.

## Run 2 — cover/Poisson traffic disabled: routing proven

`setupMixTunnel({ disableCoverTraffic: true, disablePoissonTraffic: true, connectTimeoutMs: 90000, iprMaxAttempts: 5 })`

| Step | Result | Time |
|---|---|---|
| Tunnel setup | OK, ready | 48,224 ms |
| mixFetch http://example.com | OK 200 | 14,097 ms |
| mixFetch https://example.com | OK 200 | 6,495 ms |
| mixFetch IP echo | OK — exit IP differed from direct IP | 8,832 ms |
| mixFetch BSC testnet eth_blockNumber | OK (0x8e14128) | 12,852 ms |

Direct IP and mixnet exit IP were different addresses (values recorded in the
run log; direct IP is not republished here). This is the source-IP evidence:
the destination saw the IPR exit, not this machine.

Trade-off stated honestly: disabling cover/Poisson traffic weakens
timing-correlation resistance versus full mixnet defaults. It was necessary
for requests to complete on this network; the product discloses it in every
Routing Report's failure modes instead of hiding it.

## End-to-end product check over the mixnet (same day)

`node bin/cli.js check 0x78867BbEeF44f2326bF8DDd1941a4439382EF2A7 --chain 97 --size 0.1 --json`
(BUSD testnet token, read-only):

- Tunnel setup 82,371 ms; 24 external calls, **all 24 via Nym mixnet**, 0 clearnet.
- Median mixnet request latency 4,170 ms.
- Pinned block 148,981,320; verdict WARN, score 65, confidence 0.667.
- Metadata/owner/selectors/pair/exit-simulation proven; verified-source,
  paused and transfer tax honestly `unknown`.
- Exit simulation net out: 0.01→0.009944, 0.1→0.098028, 0.5→0.461033,
  1→0.858349 BNB; maxSafeSize 1 BNB under default policy.

## What is proven / not proven

Proven: mixFetch routing from Node on this machine with the options above;
IP seen by destination differs; BSC testnet JSON-RPC reads complete through
the tunnel; fail-closed behaviour (unit tests, zero direct calls).
Not proven: browser tunnel from the demo page (code path present, not yet
exercised in a real browser); routing with cover traffic enabled; mainnet
reads (supported read-only in code, default is testnet); latency under load.

## Follow-up proofs (17 Dec 2026, evening)

### Browser tunnel — proven in headless Chromium

Harness: `scripts/browser-check.mjs` (CDP, no extra deps) driving the real
demo page (`npm run demo`, http://127.0.0.1:8787/), entering BUSD testnet
`0x78867BbEeF44f2326bF8DDd1941a4439382EF2A7`, chain 97, clicking the real
"Cek lewat mixnet" button. VM egress needs a proxy chain
(`scripts/chain-proxy.mjs`) and `--ignore-certificate-errors` because the
VM egress proxy MITMs TLS with a local CA; neither is a product requirement
on a normal network.

Two real bugs found and fixed by this run:
1. CSP `script-src` blocked the inline importmap (module specifier
   unresolved) — fixed by pinning the importmap sha256 in the CSP.
2. CSP `connect-src` blocked gateway discovery to
   `validator.nymtech.net` — added explicitly; disclosed as SDK-internal
   clearnet setup in every Routing Report.

Result: tunnel ready in 66,499 ms; verdict WARN, score 65, confidence
0.667, pinned block 148,991,335; **25/25 external flows via Nym mixnet,
0 clearnet**, median latency 3,123 ms; source-IP check showed the mixnet
exit IP. `crossOriginIsolated: true`.

### Cover + Poisson traffic — proven ON with generous timeouts

`scripts/cover-experiment.mjs`, one combo per process,
`connectTimeoutMs: 240000, iprMaxAttempts: 8, iprAttemptTimeoutMs: 45000`:

| Combo | Setup | IP echo | RPC eth_blockNumber |
|---|---|---|---|
| cover on, Poisson off | 30,812 ms | 6,616 ms OK | 5,597 ms OK |
| cover off, Poisson on | 62,122 ms | 9,087 ms OK | 8,003 ms OK |
| **both on (full defaults)** | **34,405 ms** | **12,003 ms OK** | **10,120 ms OK** |

Product config (`TUNNEL_OPTS` in `src/transport.js`, shared by web/CLI/MCP)
is now cover + Poisson ON. No silent downgrade: failure = fail-closed.
Parallel probe bursts under cover traffic timed out once; RPC concurrency
is capped at 2 with one same-transport retry (`src/engine.js`).

### Mainnet read-only + live tax/honeypot — proven via mixnet

`node bin/cli.js check 0x55d398326f99059fF775485246999027B3197955 --chain 56 --size 0.1 --json`
(USDT mainnet, read-only; no transaction/wallet/funds):

- Tunnel setup 31,367 ms (cover + Poisson on); **30/30 flows via Nym,
  0 clearnet**, median 861 ms; pinned block 139,863,214.
- Verdict WARN 65, confidence 0.8 (active owner + mint selector caps).
- Live tax/honeypot probe (`src/simulate.js`, `eth_simulateV1`
  buy→approve→sell round-trip, 0.1 BNB simulated): **buy tax 0%, sell tax
  0%, sell leg succeeded (not a honeypot), net out 0.099500628 BNB**.
- Remaining honest unknowns on that run: `paused()`, Sourcify status,
  LP-locker share.

## Updated proven / not proven

Proven: Node + browser mixnet routing; cover + Poisson on; fail-closed;
mainnet read-only; live tax/honeypot simulation probe; deterministic
verdict/policy (21 unit tests).
Not proven: public hosting of the demo; sender-allowlist honeypots that
only block non-simulated sellers; holder concentration; latency under load.

Second browser run with the final cover+Poisson-ON config: tunnel ready
23,253 ms, verdict WARN 65 (confidence 0.6), 28 mixnet samples, median
1,189 ms — but total check time ~400 s because a few requests were very
slow under cover traffic. Latency variance is the honest cost; the UI
shows tunnel status and per-flow ms instead of hiding it.
