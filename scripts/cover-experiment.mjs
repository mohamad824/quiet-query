// Cover/Poisson traffic experiment: one combo per process (tunnel singleton).
// Usage: node scripts/cover-experiment.mjs <cover-on-poisson-off|cover-off-poisson-on|both-on>
// Measures tunnel setup + IP echo + BSC testnet eth_blockNumber via mixnet.
import { setupMixTunnel, mixFetch, disconnectMixTunnel } from '@nymproject/mix-fetch';

const combo = process.argv[2];
const opts = {
  'cover-on-poisson-off': { disableCoverTraffic: false, disablePoissonTraffic: true },
  'cover-off-poisson-on': { disableCoverTraffic: true, disablePoissonTraffic: false },
  'both-on': { disableCoverTraffic: false, disablePoissonTraffic: false },
}[combo];
if (!opts) { console.error('unknown combo'); process.exit(2); }
Object.assign(opts, { connectTimeoutMs: 240000, iprMaxAttempts: 8, iprAttemptTimeoutMs: 45000 });

const timed = async (label, fn) => {
  const t0 = Date.now();
  try {
    const out = await fn();
    console.log(JSON.stringify({ combo, label, ok: true, ms: Date.now() - t0, out: String(out).slice(0, 80) }));
    return true;
  } catch (e) {
    console.log(JSON.stringify({ combo, label, ok: false, ms: Date.now() - t0, error: String(e?.message || e).slice(0, 160) }));
    return false;
  }
};
const up = await timed('setup', async () => { await setupMixTunnel(opts); return 'ready'; });
if (up) {
  await timed('ip-echo', async () => (await (await mixFetch('https://api.ipify.org?format=json')).json()).ip);
  await timed('rpc-blockNumber', async () => {
    const res = await mixFetch('https://data-seed-prebsc-1-s1.binance.org:8545', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
    });
    return (await res.json()).result;
  });
}
try { await disconnectMixTunnel(); } catch { /* already down */ }
process.exit(0);
