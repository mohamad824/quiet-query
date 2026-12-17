#!/usr/bin/env node
// CLI surface of the Agent Pre-Trade Guard. Read-only; no wallet, no signing.
import { checkToken, createTransport, buildRoutingReport, routingReportMarkdown, snapshotOf, diffSnapshots, fixtureNames } from '../src/index.js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(name);
const cmd = args[0];

function usage() {
  console.log(`linieee Shielded Safety Agent — read-only BSC token safety guard

Usage:
  shielded-check check <address> [--chain 97|56] [--size BNB] [--json]
                                 [--fixture ${fixtureNames.join('|')}] [--direct]
                                 [--policy policy.json] [--watch watchlist.json]
  shielded-check routing-report [--direct-compare] [--json]
  shielded-check watchlist-diff <watchlist.json> [--fixture NAME | <address>]

Default transport is shielded (Nym mixnet, fail-closed). --direct is an
explicit, labelled clearnet comparison and is recorded in the Routing Report.
Fixtures are simulated and labelled as such.`);
}

async function makeTransport() {
  if (has('--fixture')) return createTransport({ mode: 'simulated' });
  if (has('--direct')) return createTransport({ mode: 'direct' });
  // SDK tunnel logs go to stderr so stdout stays clean JSON.
  const origLog = console.log, origInfo = console.info;
  console.log = (...a) => console.error(...a); console.info = console.log;
  const { setupMixTunnel, mixFetch } = await import('@nymproject/mix-fetch');
  const transport = createTransport({ mode: 'shielded', setupImpl: () => setupMixTunnel({ disableCoverTraffic: true, disablePoissonTraffic: true }), mixFetchImpl: mixFetch });
  try { await transport.start(); } finally { console.log = origLog; console.info = origInfo; }
  return transport;
}

async function runCheck(address) {
  const transport = await makeTransport();
  const policy = flag('--policy') ? JSON.parse(readFileSync(flag('--policy'), 'utf8')) : undefined;
  const result = await checkToken({
    address, fixture: flag('--fixture'),
    chainId: Number(flag('--chain') || 97),
    sizeBNB: flag('--size') ? Number(flag('--size')) : undefined,
    policy, fetchFn: transport.fetchFn,
  });
  result.routing = buildRoutingReport({ transport });
  const watchFile = flag('--watch');
  if (watchFile) {
    const store = existsSync(watchFile) ? JSON.parse(readFileSync(watchFile, 'utf8')) : {};
    const snap = snapshotOf(result);
    if (store[result.address]) result.watchlistDiff = diffSnapshots(store[result.address], snap);
    store[result.address] = snap;
    writeFileSync(watchFile, JSON.stringify(store, null, 2));
  }
  return result;
}

function printHuman(r) {
  console.log(`${r.simulated ? '[SIMULATED] ' : ''}${r.facts.metadata?.symbol || ''} ${r.address} (chain ${r.chainId}, block ${r.block})`);
  console.log(`VERDICT ${r.verdict}  score ${r.score}/100  confidence ${r.confidence}  maxSafeSize ${r.maxSafeSizeBNB} BNB`);
  console.log('Exit simulation (net out per size):');
  for (const s of r.exitSizes) console.log(`  ${s.inBNB} BNB in -> ${s.netOutBNB} BNB out (loss ${s.lossPct}%)${s.ok ? '' : ' FAILED'}`);
  if (r.caps.length) console.log('Caps:', r.caps.map((c) => `${c.max} (${c.why})`).join('; '));
  console.log('Reasons:'); for (const x of r.reasons) console.log('  -', x);
  console.log('Evidence:');
  for (const e of r.facts.evidence) console.log(`  [${e.status}] ${e.probe}: ${e.raw} (${e.source}, block ${e.block})`);
  if (r.watchlistDiff) console.log('Watchlist diff:', JSON.stringify(r.watchlistDiff, null, 2));
  console.log(r.disclaimer);
}

try {
  if (!cmd || cmd === '--help' || cmd === '-h') usage();
  else if (cmd === 'check') {
    const address = args[1] && !args[1].startsWith('--') ? args[1] : undefined;
    const r = await runCheck(address);
    if (has('--json')) console.log(JSON.stringify(r, null, 2)); else printHuman(r);
    process.exit(r.verdict === 'BLOCK' ? 3 : 0);
  } else if (cmd === 'routing-report') {
    const transport = await makeTransport();
    let ipCheck = null;
    try {
      const via = await (await transport.fetchFn('https://api.ipify.org?format=json')).json();
      ipCheck = { viaMixnet: via.ip, direct: null };
      if (has('--direct-compare')) {
        const direct = await (await transport.directCompare('https://api.ipify.org?format=json')).json();
        ipCheck.direct = direct.ip;
      }
    } catch (e) { ipCheck = { viaMixnet: null, direct: null, error: e.message }; }
    const report = buildRoutingReport({ transport, ipCheck, includeDirectIp: has('--show-direct-ip') });
    console.log(has('--json') ? JSON.stringify(report, null, 2) : routingReportMarkdown(report));
  } else if (cmd === 'watchlist-diff') {
    const file = args[1];
    const store = JSON.parse(readFileSync(file, 'utf8'));
    const r = await runCheck(args[2] && !args[2].startsWith('--') ? args[2] : undefined);
    const before = store[r.address];
    console.log(JSON.stringify(before ? diffSnapshots(before, snapshotOf(r))
      : { address: r.address, changes: [], note: 'no previous snapshot' }, null, 2));
  } else { usage(); process.exit(1); }
} catch (e) {
  console.error(`ERROR: ${e.message}`);
  process.exit(2);
}
