# DRAFT — 60s video script (do not record/post without Zul's approval)

Title card (locked format):
linieee Shielded Safety Agent — BSC Token Safety Checks Routed Through the Nym Mixnet, Fail-Closed

Setup before recording (exact commands):
```bash
cd shielded-safety-agent && npm install && npm run demo
# open http://127.0.0.1:8787/
```
Pre-warm the tunnel once before recording (setup takes ~30–70 s); the
recording shows the honest tunnel status, sped up only if labelled.

| Time | Screen | Voiceover / caption |
|---|---|---|
| 0–5s | Title card + demo page | "Every BSC safety check tells an RPC provider your IP, the token, and the timing. This one doesn't." |
| 5–15s | Click HONEYPOT fixture (labelled SIMULATED) | "Simulated honeypot fixture: verdict BLOCK, score capped, sell leg fails. Deterministic policy in code — not a prompt." |
| 15–25s | Click SAFE fixture | "Safe fixture: ALLOW, exit simulation net-out per size, maxSafeSize. Same engine for web, CLI, and MCP agents." |
| 25–40s | Paste BUSD testnet `0x78867BbEeF44f2326bF8DDd1941a4439382EF2A7`, chain 97, click "Cek lewat mixnet"; tunnel status connecting → ready | "Live check: every query travels through the Nym mixnet, cover traffic on. Tunnel down means blocked — fail-closed, never silently direct." |
| 40–52s | Scroll Routing Report table + source-IP check | "The Routing Report lists every external call: destination, via Nym or direct, reason, latency. Verify it yourself in the repo." |
| 52–60s | README + repo URL | "Read-only, no wallet. Code and spike evidence: github.com/mohamad824/shielded-safety-agent" |

Honesty rules for the recording:
- Fixtures stay labelled SIMULATED on screen; never present them as live.
- If tunnel setup is sped up, caption the real setup time from the UI.
- No anonymity claim: contents remain visible to the RPC destination;
  IP and IP↔token↔timing linkage are hidden.
