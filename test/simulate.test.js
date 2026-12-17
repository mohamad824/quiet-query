import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSimCalls, interpretRoundTrip } from '../src/simulate.js';

const TOKEN = '0x000000000000000000000000000000000000beef';
const WBNB = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
const ROUTER = '0x10ed43c718714eb63d5aa57b78b54704e256024e';

test('sim calls: buy-only then buy+approve+sell, simulated value only', () => {
  const buyOnly = buildSimCalls({ token: TOKEN, wbnb: WBNB, router: ROUTER });
  assert.equal(buyOnly.length, 2);
  assert.ok(buyOnly[0].data.startsWith('0xb6f9de95'));
  assert.equal(BigInt(buyOnly[0].value), 10n ** 17n);
  const full = buildSimCalls({ token: TOKEN, wbnb: WBNB, router: ROUTER, sellAmount: 12345n });
  assert.equal(full.length, 5);
  assert.ok(full[1].data.startsWith('0x095ea7b3'));
  assert.ok(full[2].data.startsWith('0x5c11d795'));
});

test('interpret: clean round-trip => no honeypot, zero tax', () => {
  const r = interpretRoundTrip({ quoteBuyTokens: 1000n, receivedTokens: 1000n,
    quoteSellWbnb: 99n, receivedWbnb: 99n, buyStatus: '0x1', sellStatus: '0x1' });
  assert.equal(r.honeypot, false);
  assert.equal(r.buyTaxPct, 0);
  assert.equal(r.sellTaxPct, 0);
});

test('interpret: sell revert after successful buy => honeypot', () => {
  const r = interpretRoundTrip({ quoteBuyTokens: 1000n, receivedTokens: 950n,
    quoteSellWbnb: 94n, receivedWbnb: 0n, buyStatus: '0x1', sellStatus: '0x0' });
  assert.equal(r.honeypot, true);
  assert.equal(r.buyTaxPct, 5);
  assert.equal(r.sellTaxPct, null);
});

test('interpret: measured sell tax', () => {
  const r = interpretRoundTrip({ quoteBuyTokens: 1000n, receivedTokens: 1000n,
    quoteSellWbnb: 100n, receivedWbnb: 90n, buyStatus: '0x1', sellStatus: '0x1' });
  assert.equal(r.honeypot, false);
  assert.equal(r.sellTaxPct, 10);
});

test('interpret: buy failure => honeypot unknown, never guessed', () => {
  const r = interpretRoundTrip({ quoteBuyTokens: 1000n, receivedTokens: 0n,
    quoteSellWbnb: null, receivedWbnb: null, buyStatus: '0x0', sellStatus: null });
  assert.equal(r.honeypot, null);
});
