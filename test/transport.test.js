import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransport, ShieldedTransportError, buildRoutingReport, routingReportMarkdown } from '../src/index.js';

test('fail-closed: shielded request before tunnel ready is blocked, zero direct calls', async () => {
  let directCalls = 0;
  const t = createTransport({ mode: 'shielded',
    setupImpl: async () => {}, mixFetchImpl: async () => new Response('{}'),
    directFetch: async () => { directCalls++; return new Response('{}'); } });
  await assert.rejects(() => t.fetchFn('https://rpc.example'), ShieldedTransportError);
  assert.equal(directCalls, 0);
  assert.equal(t.flows()[0].route, 'blocked-fail-closed');
});
test('fail-closed: tunnel setup failure blocks, never falls back', async () => {
  let directCalls = 0;
  const t = createTransport({ mode: 'shielded',
    setupImpl: async () => { throw new Error('gateway unreachable'); },
    mixFetchImpl: async () => new Response('{}'),
    directFetch: async () => { directCalls++; return new Response('{}'); } });
  await assert.rejects(() => t.start(), /no direct fallback/);
  await assert.rejects(() => t.fetchFn('https://rpc.example'), ShieldedTransportError);
  assert.equal(directCalls, 0);
});
test('shielded ready: request travels via mixFetch only', async () => {
  let mixCalls = 0, directCalls = 0;
  const t = createTransport({ mode: 'shielded', setupImpl: async () => {},
    mixFetchImpl: async () => { mixCalls++; return new Response('{"ok":true}'); },
    directFetch: async () => { directCalls++; return new Response('{}'); } });
  await t.start();
  await t.fetchFn('https://rpc.example');
  assert.equal(mixCalls, 1); assert.equal(directCalls, 0);
  assert.equal(t.flows()[0].route, 'mixnet');
});
test('simulated mode blocks network by design', async () => {
  const t = createTransport({ mode: 'simulated' });
  await assert.rejects(() => t.fetchFn('https://rpc.example'), ShieldedTransportError);
});
test('routing report: table per external call with via + reason, failure modes, redacted direct IP', async () => {
  const t = createTransport({ mode: 'shielded', setupImpl: async () => {},
    mixFetchImpl: async () => new Response('{}'),
    directFetch: async () => new Response('{"ip":"203.0.113.7"}') });
  await t.start();
  await t.fetchFn('https://data-seed-prebsc-1-s1.binance.org:8545');
  await t.directCompare('https://api.ipify.org?format=json');
  const r = buildRoutingReport({ transport: t,
    ipCheck: { viaMixnet: '198.51.100.9', direct: '203.0.113.7' } });
  assert.equal(r.outboundFlows.length, 2);
  assert.equal(r.outboundFlows[0].via, 'Nym mixnet');
  assert.match(r.outboundFlows[0].reason, /mixnet/);
  assert.equal(r.outboundFlows[1].via, 'direct (clearnet)');
  assert.equal(r.sourceIpCheck.direct, '[redacted]');
  assert.equal(r.sourceIpCheck.differs, true);
  assert.ok(r.failureModes.length >= 4);
  const md = routingReportMarkdown(r);
  assert.match(md, /\| Destination \| Via \| Reason \|/);
  assert.match(md, /Failure modes/);
  assert.ok(!md.includes('203.0.113.7'));
});
