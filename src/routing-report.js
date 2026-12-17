// Routing Report in the 4-part shape Nym documents for reviewers:
// 1 outbound flows, 2 source-IP check, 3 bypass check, 4 latency.
// Direct IP is redacted by default; it only appears if the user opts in.
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export function buildRoutingReport({
  transport, ipCheck = null, bypassCheck = null, includeDirectIp = false,
} = {}) {
  const flows = transport ? transport.flows() : [];
  const mixLat = flows.filter((f) => f.route === 'mixnet' && f.ok).map((f) => f.ms);
  const clearnet = flows.filter((f) => f.route.startsWith('clearnet'));
  const blocked = flows.filter((f) => f.route.startsWith('blocked'));
  return {
    generatedAt: new Date().toISOString(),
    mode: transport?.mode ?? 'unknown',
    tunnelState: transport?.state ?? 'unknown',
    tunnelSetupMs: transport?.setupMs ?? null,
    // Track-required table: every external call, destination, via Nym or
    // direct, and the reason. This table must match the implementation.
    outboundFlows: flows.map((f) => ({
      destination: f.host,
      via: f.route === 'mixnet' ? 'Nym mixnet'
        : f.route.startsWith('clearnet') ? 'direct (clearnet)'
        : 'blocked (never sent)',
      reason: f.note || (f.route === 'mixnet'
        ? 'sensitive investigation query; shielded mode routes all app traffic via mixnet'
        : f.route.startsWith('clearnet')
          ? 'explicit user-requested comparison only'
          : 'fail-closed: tunnel not ready'),
      ms: f.ms, ok: f.ok,
    })),
    failureModes: [
      'Tunnel setup failure or tunnel not ready: every shielded request is blocked with FAIL_CLOSED; no silent direct fallback exists in the code path.',
      'Mixnet request timeout (observed in spike run 1 with cover/Poisson traffic on): request fails visibly; the app does not retry over clearnet.',
      'Exit gateway rate-limiting by public RPC: request fails visibly; retry stays on the mixnet.',
      'Browser: destinations outside CSP connect-src are blocked by the browser itself.',
      'Cover + Poisson traffic ON (proven 17 Dec 2026 with generous tunnel timeouts; see docs/SPIKE.md). Cost is latency: setup ~30-70s, requests seconds each. No silent downgrade: if the full-privacy config fails, requests fail closed.',
    ],
    clearnetFlowCount: clearnet.length,
    blockedFlowCount: blocked.length,
    sourceIpCheck: ipCheck ? {
      viaMixnet: ipCheck.viaMixnet ?? null,
      direct: includeDirectIp ? (ipCheck.direct ?? null) : '[redacted]',
      differs: ipCheck.viaMixnet && ipCheck.direct
        ? ipCheck.viaMixnet !== ipCheck.direct : null,
    } : { viaMixnet: null, direct: '[redacted]', differs: null, note: 'not run' },
    bypassCheck: bypassCheck ?? {
      method: 'not run',
      note: 'Node: diagnostics_channel net.client.socket; browser: CSP connect-src',
    },
    latency: { mixnetMedianMs: median(mixLat), mixnetSamples: mixLat.length },
    honestLimits: [
      'Mixnet hides the user IP and IP<->token<->timing linkage from RPC/API providers.',
      'It does NOT hide request contents from the destination: the RPC still sees which token was queried.',
      'Clearnet flows, if any, are listed above with their reason; shielded mode never falls back silently.',
      'SDK-internal setup is clearnet by design: gateway discovery (validator.nymtech.net) and the websocket to the entry gateway see the user IP. They do not see which token is queried; investigation queries themselves travel only via the mixnet.',
    ],
  };
}

export function routingReportMarkdown(r) {
  const lines = [
    '# Routing Report — linieee Shielded Safety Agent', '',
    `Generated: ${r.generatedAt} · mode: ${r.mode} · tunnel: ${r.tunnelState}` +
      (r.tunnelSetupMs != null ? ` · setup ${r.tunnelSetupMs} ms` : ''), '',
    '## 1. Outbound flows', '',
    '| Destination | Via | Reason | ms | OK |', '|---|---|---|---|---|',
    ...(r.outboundFlows.length
      ? r.outboundFlows.map((f) => `| ${f.destination} | ${f.via} | ${f.reason} | ${f.ms} | ${f.ok} |`)
      : ['| (none recorded) | | | | |']),
    '', '## 2. Source-IP check', '',
    `- via mixnet: ${r.sourceIpCheck.viaMixnet ?? 'not run'}`,
    `- direct: ${r.sourceIpCheck.direct}`,
    `- differs: ${r.sourceIpCheck.differs ?? 'unknown'}`,
    '', '## 3. Bypass check', '',
    `- method: ${r.bypassCheck.method}`,
    ...(r.bypassCheck.note ? [`- note: ${r.bypassCheck.note}`] : []),
    ...(r.bypassCheck.socketsDuringAppPhase != null
      ? [`- sockets opened during app phase: ${r.bypassCheck.socketsDuringAppPhase}`] : []),
    '', '## 4. Latency', '',
    `- mixnet median: ${r.latency.mixnetMedianMs ?? 'n/a'} ms (${r.latency.mixnetSamples} samples)`,
    '', '## Failure modes (stated honestly)', '',
    ...r.failureModes.map((x) => `- ${x}`),
    '', '## Honest limits', '',
    ...r.honestLimits.map((x) => `- ${x}`), '',
  ];
  return lines.join('\n');
}

// Node bypass check: count TCP client sockets opened while fn() runs.
// mixFetch opens no socket per request (traffic rides the tunnel gateway
// connection), so app-phase sockets indicate a clearnet bypass.
export async function nodeBypassCheck(fn) {
  let dc;
  try { dc = await import('node:diagnostics_channel'); }
  catch { return { method: 'diagnostics_channel unavailable', socketsDuringAppPhase: null }; }
  let count = 0;
  const handler = () => { count++; };
  try {
    dc.subscribe('net.client.socket', handler);
    const result = await fn();
    return { method: 'node diagnostics_channel net.client.socket', socketsDuringAppPhase: count, result };
  } finally {
    try { dc.unsubscribe('net.client.socket', handler); } catch { /* noop */ }
  }
}
