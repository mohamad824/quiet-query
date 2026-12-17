import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { checkToken, snapshotOf, diffSnapshots } from '../src/index.js';

test('watchlist diff catches owner/tax/pause/LP/liquidity changes', async () => {
  const before = snapshotOf(await checkToken({ fixture: 'safe' }));
  const after = { ...before, owner: '0x9999999999999999999999999999999999999999',
    renounced: false, paused: true, taxSellPct: 25, reserveBNB: 40,
    lpBurnedPct: 10, verdict: 'BLOCK', score: 30, at: new Date().toISOString() };
  const d = diffSnapshots(before, after);
  const fields = d.changes.map((c) => c.field);
  for (const f of ['owner', 'paused', 'taxSellPct', 'reserveBNB', 'lpBurnedPct', 'verdict']) {
    assert.ok(fields.includes(f), `missing ${f}`);
  }
  assert.equal(d.alert, true);
  assert.ok(d.changes.some((c) => c.field === 'taxSellPct' && c.severity === 'critical'));
});
test('watchlist diff: no change => no alert', async () => {
  const s = snapshotOf(await checkToken({ fixture: 'safe' }));
  const d = diffSnapshots(s, { ...s });
  assert.equal(d.changes.length, 0); assert.equal(d.alert, false);
});

function mcpSession(lines) {
  return new Promise((resolve, reject) => {
    const p = spawn('node', ['bin/mcp.js'], { cwd: new URL('..', import.meta.url).pathname });
    let buf = '';
    p.stdout.on('data', (d) => { buf += d; });
    p.on('error', reject);
    p.on('close', () => resolve(buf.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))));
    for (const l of lines) p.stdin.write(JSON.stringify(l) + '\n');
    p.stdin.end();
    setTimeout(() => p.kill(), 15000);
  });
}
test('MCP tools/list + check_bsc_token fixture + watchlist_diff', async () => {
  const out = await mcpSession([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'check_bsc_token', arguments: { fixture: 'safe', sizeBNB: 0.1 } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'routing_report', arguments: { fixture: true } } },
  ]);
  assert.deepEqual(out[1].result.tools.map((t) => t.name),
    ['check_bsc_token', 'routing_report', 'watchlist_diff']);
  assert.equal(out[2].result.structuredContent.verdict, 'ALLOW');
  assert.ok(out[2].result.structuredContent.snapshot);
  assert.ok(out[3].result.structuredContent.failureModes.length >= 4);
});
