# DRAFT — X post (do not post without Zul's approval)

Title line (locked format):
linieee Shielded Safety Agent — BSC Token Safety Checks Routed Through the Nym Mixnet, Fail-Closed

## Post (EN)

Most BSC safety checks broadcast exactly what you're investigating: your IP,
the token, the timing — straight to an RPC provider.

linieee Shielded Safety Agent routes every investigation query through the
@nymproject mixnet, fail-closed: tunnel down = request blocked, never
silently direct.

Deterministic ALLOW/WARN/BLOCK verdict, exit simulation per size, live
tax/honeypot probe, and a Routing Report you can verify yourself.
Web + CLI + MCP for agents. Read-only, no wallet.

Code + evidence: https://github.com/mohamad824/shielded-safety-agent

## Notes

- Claims checked against docs/SPIKE.md: browser tunnel proven, cover +
  Poisson traffic on, mainnet read-only 30/30 flows via mixnet.
- No reward/placement claim. No anonymity overclaim (transport privacy,
  request contents still visible to the RPC destination).
- Attach: 60s video (docs/launch/video-script-60s.md) or Routing Report
  screenshot.
