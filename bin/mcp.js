#!/usr/bin/env node
// MCP server (stdio, JSON-RPC 2.0, newline-delimited). No heavy dependency.
// Tools: check_bsc_token, routing_report, watchlist_diff.
// The verdict is computed by deterministic policy code in src/scoring.js —
// the calling model cannot talk its way past it.
import { createInterface } from 'node:readline';
import { checkToken, createTransport, buildRoutingReport, snapshotOf, diffSnapshots, DEFAULT_POLICY } from '../src/index.js';
// SDK tunnel logs must never pollute stdout (JSON / MCP protocol).
console.log = (...a) => console.error(...a); console.info = console.log;

const TOOLS = [
  { name: 'check_bsc_token',
    description: 'Pre-trade safety guard for a BEP-20 token. Returns deterministic ALLOW/WARN/BLOCK verdict, score, caps, confidence, maxSafeSizeBNB, net exit per size, and per-probe evidence at a pinned block. Read-only; queries route via Nym mixnet fail-closed unless fixture/direct is explicitly requested.',
    inputSchema: { type: 'object', properties: {
      address: { type: 'string', description: '0x token address (omit when fixture is used)' },
      chainId: { type: 'number', enum: [97, 56], default: 97 },
      sizeBNB: { type: 'number', description: 'intended position size in BNB' },
      fixture: { type: 'string', enum: ['safe', 'honeypot', 'ownerActive'], description: 'simulated demo token, labelled simulated' },
      direct: { type: 'boolean', description: 'explicit clearnet comparison; recorded in routing report' },
      policy: { type: 'object', description: 'guard policy overrides (allowScoreAtLeast, blockScoreBelow, liquidityFloorBNB, maxExitLossPct, maxSizeBNB, minConfidenceForAllow)' },
    } } },
  { name: 'routing_report',
    description: 'Nym-format 4-part Routing Report: outbound flows, source-IP check (direct IP redacted), bypass check, latency.',
    inputSchema: { type: 'object', properties: {
      fixture: { type: 'boolean' }, directCompare: { type: 'boolean' } } } },
  { name: 'watchlist_diff',
    description: 'Diff two watchlist snapshots (owner/tax/pause/LP/liquidity/verdict changes). Snapshots come from check_bsc_token results via snapshotOf shape.',
    inputSchema: { type: 'object', required: ['before', 'after'], properties: {
      before: { type: 'object' }, after: { type: 'object' } } } },
];

let transportPromise = null;
async function getTransport({ fixture, direct }) {
  if (fixture) return createTransport({ mode: 'simulated' });
  if (direct) return createTransport({ mode: 'direct' });
  if (!transportPromise) {
    transportPromise = (async () => {
      const { setupMixTunnel, mixFetch } = await import('@nymproject/mix-fetch');
      const t = createTransport({ mode: 'shielded', setupImpl: () => setupMixTunnel({ disableCoverTraffic: true, disablePoissonTraffic: true }), mixFetchImpl: mixFetch });
      await t.start();
      return t;
    })();
  }
  return transportPromise;
}

async function callTool(name, a = {}) {
  if (name === 'check_bsc_token') {
    const transport = await getTransport(a);
    const result = await checkToken({
      address: a.address, fixture: a.fixture, chainId: a.chainId || 97,
      sizeBNB: a.sizeBNB, policy: a.policy, fetchFn: transport.fetchFn,
    });
    result.routing = buildRoutingReport({ transport });
    result.snapshot = snapshotOf(result);
    return result;
  }
  if (name === 'routing_report') {
    const transport = await getTransport({ fixture: a.fixture });
    let ipCheck = null;
    if (!a.fixture) {
      try {
        const via = await (await transport.fetchFn('https://api.ipify.org?format=json')).json();
        ipCheck = { viaMixnet: via.ip, direct: null };
        if (a.directCompare) {
          const d = await (await transport.directCompare('https://api.ipify.org?format=json')).json();
          ipCheck.direct = d.ip;
        }
      } catch (e) { ipCheck = { viaMixnet: null, direct: null, error: e.message }; }
    }
    return buildRoutingReport({ transport, ipCheck });
  }
  if (name === 'watchlist_diff') return diffSnapshots(a.before, a.after);
  throw new Error(`unknown tool: ${name}`);
}

const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
const rl = createInterface({ input: process.stdin });
let queue = Promise.resolve();
rl.on('line', (line) => { queue = queue.then(() => handle(line)); });
async function handle(line) {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  try {
    if (method === 'initialize') {
      send({ jsonrpc: '2.0', id, result: {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'linieee-shielded-safety-agent', version: '0.1.0' },
        instructions: `Deterministic BSC pre-trade guard. Default policy: ${JSON.stringify(DEFAULT_POLICY)}`,
      } });
    } else if (method === 'notifications/initialized') {
      // no response
    } else if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (method === 'tools/call') {
      const result = await callTool(params.name, params.arguments || {});
      send({ jsonrpc: '2.0', id, result: {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result, isError: false,
      } });
    } else if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } });
    }
  } catch (e) {
    if (id !== undefined) {
      send({ jsonrpc: '2.0', id, result: {
        content: [{ type: 'text', text: `ERROR: ${e.message}` }], isError: true,
      } });
    }
  }
}
