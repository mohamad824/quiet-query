// Mixnet spike: prove (or disprove) that mixFetch works from this machine.
// Measures tunnel setup, IP echo direct vs mixnet, BSC testnet JSON-RPC read.
// Read-only. No wallet, no signature, no funds.
import { setupMixTunnel, mixFetch, disconnectMixTunnel, getTunnelState } from '@nymproject/mix-fetch';

const RPC = process.env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.binance.org:8545';
const ECHO = 'https://api.ipify.org?format=json';
const t = () => Date.now();
const out = { startedAt: new Date().toISOString(), rpc: RPC, steps: {} };

async function timed(name, fn) {
  const start = t();
  try {
    const value = await fn();
    out.steps[name] = { ok: true, ms: t() - start, value };
    console.log(`${name}: OK ${t() - start}ms`, JSON.stringify(value));
    return value;
  } catch (e) {
    out.steps[name] = { ok: false, ms: t() - start, error: String(e?.message || e) };
    console.log(`${name}: FAIL ${t() - start}ms`, String(e?.message || e));
    return null;
  }
}

const rpcBody = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] });
const rpcInit = { method: 'POST', headers: { 'content-type': 'application/json' }, body: rpcBody };

await timed('direct_ip_echo', async () => (await (await fetch(ECHO)).json()).ip);
await timed('direct_rpc_block', async () => (await (await fetch(RPC, rpcInit)).json()).result);
await timed('tunnel_setup', async () => { await setupMixTunnel(); return getTunnelState?.() ?? 'ready'; });
if (out.steps.tunnel_setup.ok) {
  await timed('mixnet_ip_echo', async () => (await (await mixFetch(ECHO)).json()).ip);
  await timed('mixnet_rpc_block', async () => (await (await mixFetch(RPC, rpcInit)).json()).result);
  await timed('mixnet_ip_echo_2', async () => (await (await mixFetch(ECHO)).json()).ip);
  await timed('disconnect', async () => { await disconnectMixTunnel(); return 'disconnected'; });
}
out.ipDiffers = Boolean(
  out.steps.direct_ip_echo?.value && out.steps.mixnet_ip_echo?.value &&
  out.steps.direct_ip_echo.value !== out.steps.mixnet_ip_echo.value);
console.log('\nSPIKE_RESULT ' + JSON.stringify(out, null, 2));
process.exit(out.steps.mixnet_rpc_block?.ok ? 0 : 2);
