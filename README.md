# linieee Shielded Safety Agent

**A deterministic BSC token safety guard whose investigation queries travel
through the Nym mixnet, fail-closed.** One engine, three surfaces:

1. **Agent Pre-Trade Guard (MCP/CLI)** — `ALLOW / WARN / BLOCK` verdict from
   auditable policy code (not a prompt), binding caps, `maxSafeSize`, and net
   exit out per position size, before an agent signs anything.
2. **Shielded Safety Checker (web)** — paste an address, get verdict +
   per-probe evidence + a live Routing Report. No account, no wallet.
3. **Local watchlist** — snapshots stay on the device; recheck diffs catch
   owner / tax / pause / LP / liquidity changes ("safe today, changed tomorrow").

This is **not a generic RPC/wallet routing proxy**. The mixnet is the
transport layer; the product value is the deterministic safety verdict, the
size-aware exit simulation, and the agent guard on top of it. The Nym track
gallery (scanned 17 Dec 2026) is dominated by generic RPC routing; no token
safety checker / honeypot checker / pre-trade guard was present.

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
- **Fail-closed, no silent fallback:** tunnel not ready or setup failed =>
  request blocked with `FAIL_CLOSED`. There is no direct-fallback code path.
  Proven by tests counting direct calls (must stay 0): `npm test`.
- Routing Report is a **table of every external call** — destination, via
  Nym or direct, reason — plus source-IP check, bypass check, latency, and
  stated failure modes (`src/routing-report.js`). It is generated from the
  transport's own flow log, so it matches the implementation by construction.
- Live routing evidence: `docs/SPIKE.md` (tunnel setup, IP echo differing
  direct vs mixnet, BSC testnet RPC read, and a 24-call end-to-end check,
  all 24 via mixnet). Reproduce: `npm run spike`.

### BNB Chain product value (25%)
- BEP-20 probes at a pinned block: metadata, bytecode owner-power selector
  scan (mint/blacklist/pause/setTax/maxTx/upgrade leads), live `owner()`,
  `paused()`, EIP-1967 proxy slot, Sourcify verified source, PancakeSwap
  pair/reserves/LP-burned share, router round-trip exit simulation per size.
- Deterministic policy config (score thresholds, liquidity floor, max size,
  max exit loss, min confidence) evaluated in code; caps bind (honeypot/exit
  failure cap 40, unverified + active owner powers cap 55, no pair cap 45).
- Default chain is BSC testnet (97); mainnet (56) is read-only opt-in.
  No wallet, no signing, no funds anywhere in the product.

### Threat-model honesty (20%)
- Hidden: user IP from RPC/API providers; IP↔token↔timing linkage.
- **Not hidden:** request contents from the destination (the RPC still sees
  which token was queried — transport privacy, not content privacy); the fact
  that the mixnet is used; anything the user pastes into a shared report.
- Selector presence is labelled a *lead*, not proof of reachability.
  Transfer tax and honeypot status are `unknown` on live quote-based reads
  (quotes don't apply transfer tax) — never guessed, never counted clean.
  Unknown probes lower confidence.
- Cover/Poisson traffic is disabled in the current tunnel config because
  requests timed out with it on this network (spike run 1). That weakens
  timing-correlation resistance; it is disclosed in every Routing Report.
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

- Browser tunnel path is implemented but not yet exercised in a real browser;
  Node routing is proven (docs/SPIKE.md).
- Live exit simulation is quote-based: transfer tax/honeypot stay `unknown`.
- Holder concentration and LP-locker share are not yet probed (labelled
  unknown/absent rather than estimated).
- Mixnet latency is real: tunnel setup ~45–85 s observed, requests ~2–15 s.
  The UI shows tunnel status instead of hiding this.
