# VetBlind — 100% via Nym Mixnet: Fail-Closed BSC Token Safety Checks for AI Agents

**A deterministic BSC token safety guard. "100% via Nym" means precisely:
100% of the token-investigation calls the app makes after the tunnel is ready
(RPC, Sourcify, IP echo) travel through the Nym mixnet. SDK bootstrap
(gateway discovery at validator.nymtech.net and the entry-gateway websocket)
is clearnet by design and disclosed below; it does not see which token is
queried.** One engine, three surfaces:

1. **Agent Pre-Trade Guard (MCP/CLI)** — `ALLOW / WARN / BLOCK` verdict from
   auditable policy code (not a prompt), binding caps, `maxSafeSize`, and exit
   quotes per position size (quoted before transfer tax; tax is measured
   separately by a simulation round-trip), before an agent signs anything.
2. **VetBlind (web)** — paste an address, get verdict +
   per-probe evidence + a live Routing Report. No account, no wallet.
3. **Local watchlist** — snapshots stay on the device; recheck diffs catch
   owner / tax / pause / LP / liquidity changes ("safe today, changed tomorrow").

This is **not a generic RPC/wallet routing proxy**. The mixnet is the
transport layer; the product value is the deterministic safety verdict, the
size-aware exit simulation, and the agent guard on top of it. The Nym track
gallery (scanned 17 Dec 2026) is dominated by generic RPC routing; no token
safety checker / sell-simulation probe / pre-trade guard was present.

## Why this is needed (evidence, briefly)

- BSC is where token scams concentrate: Rug-Check records 20,601 confirmed
  honeypots on BSC of 20,932 across monitored chains (verified 17 Dec 2026);
  GoPlus reported a 600% monthly surge in honeypot tokens, mostly BSC.
  Vendor-measured figures (e.g. ChainAware rug-event counts) are vendor
  measurements, read as such. Sources in `../MOST-NEEDED.md`.
- Investigation metadata leaks structurally: academic work (Torres,
  arXiv:2306.08170) found thousands of wallet-address leaks to third parties
  in dApps/wallets; default RPC providers see IP + wallet + query contents.
  Every safety check today broadcasts "this IP is investigating that token,
  now, probably about to buy."
- Agents need a deterministic gate outside the prompt: an LLM can hallucinate
  an address or be prompt-injected past its own rules. The verdict here is
  computed by policy code an auditor can read (`src/scoring.js`).

## Judging criteria → where to verify each claim

Track criteria (HackQuest, verified 17 Dec 2026): network-privacy correctness
35%, BNB Chain product value 25%, threat-model honesty 20%, demo/evidence 10%,
code quality/reusability 10%. Prize allocation: 5,000 / 3,000 / 2,000 (3 places).

### Network-privacy correctness (35%)
- Every external call in shielded mode goes through `mixFetch`; the engine
  receives an injected `fetchFn` and cannot open its own connection
  (`src/engine.js`, `src/transport.js`).
- **Fail-closed in the app transport, no silent fallback:** tunnel not ready
  or setup failed => request blocked with `FAIL_CLOSED`; the engine has no
  direct-fallback code path. Proven by tests counting direct calls (must
  stay 0): `npm test`. Browser boundary, stated plainly: the demo CSP still
  permits direct connections to the RPC/Sourcify/IP-echo origins and there
  is no runtime leak guard yet, so browser fail-closed is an app-transport
  property, not an absolute browser guarantee.
- Routing Report is a **table of every external call** — destination, via
  Nym or direct, reason — plus source-IP check, bypass check, latency, and
  stated failure modes (`src/routing-report.js`), structured in the four
  parts of Nym's routing-report guide. Known checklist gaps: bootstrap
  clearnet rows, web direct-compare naming, and direct-path median are not
  yet in the table. It is generated from the
  transport's own flow log, so it matches the implementation by construction.
- Live routing evidence: `docs/SPIKE.md` (tunnel setup, IP echo differing
  direct vs mixnet, BSC testnet RPC read, and a 24-call end-to-end check,
  all 24 via mixnet). Reproduce: `npm run spike`.

### BNB Chain product value (25%)
- BEP-20 probes at a pinned block: metadata, bytecode owner-power selector
  scan (mint/blacklist/pause/setTax/maxTx/upgrade leads), live `owner()`,
  `paused()`, EIP-1967 proxy slot, Sourcify source-match status, PancakeSwap
  pair/reserves/LP-burned share, router round-trip exit simulation per size.
- Deterministic policy config (score thresholds, liquidity floor, max size,
  max exit loss, min confidence) evaluated in code; caps bind (sell-simulation/exit
  failure cap 40; cap 55 only when source is unmatched on Sourcify AND
  active owner powers are present; no pair cap 45).
- Default chain is BSC testnet (97); mainnet (56) is read-only opt-in.
  No wallet, no signing, no funds anywhere in the product.

### Threat-model honesty (20%)
- Hidden: user IP from RPC/API providers; IP↔token↔timing linkage.
- **Not hidden:** request contents from the destination (the RPC still sees
  which token was queried — transport privacy, not content privacy); the fact
  that the mixnet is used; anything the user pastes into a shared report.
- Selector presence is labelled a *lead*, not proof of reachability.
  Transfer tax and sellability are probed live by an
  `eth_simulateV1` buy→approve→sell round-trip (simulation only, no
  transaction/wallet/funds); if the simulation cannot run they stay
  `unknown` — never guessed, never counted clean. Unknown probes lower
  confidence.
- Cover + Poisson traffic is ON (proven 17 Dec 2026 with generous tunnel
  timeouts; earlier default-timeout runs timed out — see docs/SPIKE.md).
  The cost is latency, shown in the UI and every Routing Report. No silent
  downgrade: if the full-privacy config fails, requests fail closed.
- SDK-internal setup is clearnet by design: gateway discovery
  (validator.nymtech.net) and the entry-gateway websocket see the user IP.
  They do not see which token is queried.
- No anonymity overclaim: this is network-metadata privacy for safety
  queries, nothing more.

### Demo / evidence (10%)
- One command: `npm run demo` → http://127.0.0.1:8787/ (fixture demo works
  offline and is labelled SIMULATED; live check routes via mixnet).
- The protected flow is observable: tunnel status, Routing Report table,
  optional explicit direct IP comparison (recorded as clearnet in the table).
- CLI: `node bin/cli.js check --fixture honeypot` (exit code 3 on BLOCK),
  `node bin/cli.js check 0x78867BbEeF44f2326bF8DDd1941a4439382EF2A7 --chain 97 --size 0.1`
  (live via mixnet; tunnel setup can take ~1 minute),
  `node bin/cli.js routing-report --direct-compare`.
- MCP: `node bin/mcp.js` (stdio) — tools `check_bsc_token`, `routing_report`,
  `watchlist_diff`.

### Code quality / reusability (10%)
- Shared ESM library (`src/`) used unchanged by web, CLI and MCP; only
  dependency is `@nymproject/mix-fetch`. `npm test` — unit tests for
  scoring/caps/policy, selector scan, fail-closed transport, routing-report
  table/redaction, watchlist diff, MCP tools/list+call, fixture end-to-end.

## Architecture

```
web (static, CSP connect-src) ─┐
CLI (bin/cli.js) ──────────────┼─> src/engine.js  (probes, pinned block)
MCP stdio (bin/mcp.js) ────────┘   src/scoring.js (policy, caps, verdict)
                                   src/transport.js (fail-closed mixnet)
                                   src/routing-report.js (4-part table report)
                                   src/watchlist.js (local snapshot diff)
                                   src/fixtures.js (labelled simulated tokens)
```

## Disclosure

- Pre-existing assets: linieee.agent identity and its TermiX listing
  "BSC Token & Contract Safety Check" (3 USDC, published 16 Dec 2026) are the
  author's; this product is the instant, private engine behind that service.
- The scoring rubric was informed by the MIT-licensed `bsc-contract-audit`
  skill (setyamickala); all code here is an original implementation.
- AI-assisted development, disclosed as such. Eligibility/allocation terms
  are the organizer's; allocation 5,000/3,000/2,000 verified 17 Dec 2026.
- Read-only safety signal, not financial advice. Simulated fixtures are
  labelled SIMULATED everywhere; live reads default to BSC testnet.

## Limits (current)

- Browser tunnel proven in headless Chromium (docs/SPIKE.md): tunnel ready
  66,499 ms, BUSD testnet verdict WARN 65, 25/25 flows via mixnet, median
  3,123 ms. Two real bugs were found and fixed by that run (CSP importmap
  hash; validator.nymtech.net in connect-src).
- Mainnet read-only proven via mixnet (USDT, chain 56): 30/30 flows via
  Nym, 0 clearnet, tax 0%/0% and sell leg proven by simulation round-trip.
- A token whose sell only fails for non-simulated senders (e.g. sender
  allowlists) can still evade the simulation probe; verdicts say so via
  confidence, not certainty.
- Holder concentration and LP-locker share are not yet probed (labelled
  unknown/absent rather than estimated).
- Mixnet latency is real and variable: tunnel setup 23–82 s observed,
  requests ~1–12 s typical (cover traffic on), worst observed full check
  ~400 s.
  The UI shows tunnel status instead of hiding this.
