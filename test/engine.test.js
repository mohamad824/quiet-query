import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkToken, scoreFacts, evaluateExit, DEFAULT_POLICY, scanSelectors, FIXTURES } from '../src/index.js';

test('fixture safe => ALLOW, maxSafeSize 1', async () => {
  const r = await checkToken({ fixture: 'safe', sizeBNB: 0.1 });
  assert.equal(r.verdict, 'ALLOW'); assert.equal(r.maxSafeSizeBNB, 1);
  assert.equal(r.sizeVerdict, 'within-safe-size'); assert.equal(r.simulated, true);
});
test('fixture honeypot => BLOCK cap 40, maxSafeSize 0, net out 0', async () => {
  const r = await checkToken({ fixture: 'honeypot' });
  assert.equal(r.verdict, 'BLOCK'); assert.equal(r.maxSafeSizeBNB, 0);
  assert.ok(r.caps.some((c) => c.max === 40));
  assert.ok(r.exitSizes.every((s) => s.netOutBNB === 0));
});
test('fixture ownerActive => WARN, cap 55 (unverified + owner powers)', async () => {
  const r = await checkToken({ fixture: 'ownerActive' });
  assert.equal(r.verdict, 'WARN');
  assert.ok(r.caps.some((c) => c.max === 55));
  assert.ok(r.score <= 55);
});
test('policy is deterministic and auditable: stricter liquidity floor flips ALLOW', async () => {
  const a = await checkToken({ fixture: 'safe' });
  const b = await checkToken({ fixture: 'safe', policy: { liquidityFloorBNB: 500 } });
  assert.equal(a.verdict, 'ALLOW'); assert.notEqual(b.verdict, 'ALLOW');
  assert.ok(b.reasons.some((x) => x.includes('liquidity floor 500')));
});
test('policy maxSizeBNB caps maxSafeSize', () => {
  const exit = evaluateExit(FIXTURES.safe.exitSim, { ...DEFAULT_POLICY, maxSizeBNB: 0.1 });
  assert.equal(exit.maxSafeSizeBNB, 0.1);
});
test('unknown probes lower confidence, never count as clean', () => {
  const facts = structuredClone(FIXTURES.safe);
  facts.evidence = facts.evidence.map((e) => ({ ...e, status: 'unknown' }));
  const r = scoreFacts(facts);
  assert.equal(r.confidence, 0); assert.notEqual(r.verdict, 'ALLOW');
});
test('selector scan finds owner powers, ignores clean bytecode', () => {
  assert.deepEqual(scanSelectors('0x60806040').length, 0);
  const found = scanSelectors('0x' + '00'.repeat(10) + '40c10f19' + 'f9f92be4');
  assert.deepEqual(found.map((f) => f.power).sort(), ['blacklist', 'mint']);
});
test('exit sizes report net out and loss per size', async () => {
  const r = await checkToken({ fixture: 'safe' });
  assert.equal(r.exitSizes.length, 4);
  assert.ok(r.exitSizes.every((s) => s.netOutBNB > 0 && s.lossPct >= 0));
});
