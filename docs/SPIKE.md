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
