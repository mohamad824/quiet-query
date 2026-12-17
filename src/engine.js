// Deterministic BEP-20 safety engine. All network access goes through the
// injected fetchFn (mixnet transport in shielded mode) — the engine itself
// never opens a connection, so it cannot leak around the transport.
// Read-only: eth_call / eth_getCode / eth_getStorageAt / Sourcify GET only.
import { READ_SELECTORS, EIP1967_IMPL_SLOT, ZERO_ADDRESS, DEAD_ADDRESS, scanSelectors } from './selectors.js';
import { callData, encodeAddress, encodeUint, decodeUint, decodeBool, decodeAddress, decodeString, decodeUintArray, isAddress } from './abi.js';
import { scoreFacts, DEFAULT_POLICY } from './scoring.js';
import { simulateRoundTrip } from './simulate.js';
import { FIXTURES } from './fixtures.js';

export const CHAINS = {
  97: { name: 'BSC testnet', rpc: 'https://data-seed-prebsc-1-s1.binance.org:8545',
        wbnb: '0xae13d989dac2f0debff460ac112a837c89baa7cd',
        factory: '0x6725f303b657a9451d8ba641348b6761a6cc7a17',
        router: '0xD99D1c33F9fC3444f8101754aBC46c52416550D1' },
  56: { name: 'BSC mainnet (read-only)', rpc: 'https://bsc-dataseed.bnbchain.org',
        wbnb: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
        factory: '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73',
        router: '0x10ED43C718714eb63d5aA57B78B54704E256024E' },
};
const GET_PAIR = 'e6a43905';       // getPair(address,address)
const GET_AMOUNTS_OUT = 'd06ca61f'; // getAmountsOut(uint256,address[])
const SIZES_BNB = [0.01, 0.1, 0.5, 1];

export function makeRpc(fetchFn, rpcUrl) {
  let id = 0;
  // The mixnet tunnel handles limited concurrency well; bursting parallel
  // probes under cover traffic caused request timeouts (17 Dec 2026).
  // Cap in-flight RPCs at 2 and retry a timed-out read once — still over
  // the same transport, never a clearnet fallback.
  let inFlight = 0;
  const waiters = [];
  const acquire = () => new Promise((res) => {
    if (inFlight < 2) { inFlight++; res(); } else waiters.push(res);
  });
  const release = () => {
    const next = waiters.shift();
    if (next) next(); else inFlight--;
  };
  const once = async (method, params) => {
    const res = await fetchFn(rpcUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    });
    const json = await res.json();
    if (json.error) throw new Error(`${method}: ${json.error.message || 'rpc error'}`);
    return json.result;
  };
  return async (method, params = []) => {
    await acquire();
    try {
      try { return await once(method, params); }
      catch (e) {
        if (/timed out|timeout/i.test(String(e?.message || e))) return await once(method, params);
        throw e;
      }
    } finally { release(); }
  };
}

export async function gatherFacts({ address, chainId = 97, fetchFn, rpcUrl, chainConfig } = {}) {
  if (!isAddress(address)) throw new Error(`invalid address: ${address}`);
  if (!fetchFn) throw new Error('fetchFn is required (transport injection)');
  const cfg = chainConfig || CHAINS[chainId];
  if (!cfg) throw new Error(`unsupported chainId ${chainId} (use 97 testnet or 56 read-only)`);
  const rpc = makeRpc(fetchFn, rpcUrl || cfg.rpc);
  const addr = address.toLowerCase();
  const evidence = [];
  const ev = (probe, status, source, block, raw) =>
    evidence.push({ probe, status, source, block, raw: String(raw).slice(0, 200) });

  const blockHex = await rpc('eth_blockNumber');
  const block = Number(BigInt(blockHex));
  const atBlock = '0x' + block.toString(16);
  const call = (to, data) => rpc('eth_call', [{ to, data }, atBlock]);
  const tryCall = async (to, data) => { try { return await call(to, data); } catch { return null; } };

  const code = await rpc('eth_getCode', [addr, atBlock]);
  const codeExists = Boolean(code && code !== '0x');
  const selectorsFound = codeExists ? scanSelectors(code) : [];
  ev('bytecode-selectors', codeExists ? 'proven' : 'failed', 'eth_getCode', block,
     codeExists ? (selectorsFound.map((s) => s.power).join(',') || 'no owner-power selectors') : 'no contract code');

  const [nameHex, symbolHex, decimalsHex, supplyHex, ownerHex, pausedHex, implHex] = await Promise.all([
    tryCall(addr, callData(READ_SELECTORS.name)), tryCall(addr, callData(READ_SELECTORS.symbol)),
    tryCall(addr, callData(READ_SELECTORS.decimals)), tryCall(addr, callData(READ_SELECTORS.totalSupply)),
    tryCall(addr, callData(READ_SELECTORS.owner)), tryCall(addr, callData(READ_SELECTORS.paused)),
    rpc('eth_getStorageAt', [addr, EIP1967_IMPL_SLOT, atBlock]).catch(() => null),
  ]);
  const metadata = {
    name: decodeString(nameHex), symbol: decodeString(symbolHex),
    decimals: decimalsHex ? Number(decodeUint(decimalsHex)) : null,
    totalSupply: supplyHex ? String(decodeUint(supplyHex)) : null,
  };
  ev('metadata', metadata.symbol ? 'proven' : 'unknown', 'eth_call name/symbol/decimals/totalSupply', block,
     `${metadata.name || '?'} (${metadata.symbol || '?'})`);
  const owner = decodeAddress(ownerHex);
  const renounced = owner === ZERO_ADDRESS;
  ev('owner', owner ? 'proven' : 'unknown', 'eth_call owner()', block, renounced ? 'renounced' : (owner || 'no owner()'));
  const paused = decodeBool(pausedHex);
  ev('paused', paused === null ? 'unknown' : 'proven', 'eth_call paused()', block, String(paused));
  const proxyImpl = decodeAddress(implHex);
  const isProxy = Boolean(proxyImpl && proxyImpl !== ZERO_ADDRESS);
  ev('proxy', implHex ? 'proven' : 'unknown', 'EIP-1967 implementation slot', block,
     isProxy ? `proxy -> ${proxyImpl}` : 'not an EIP-1967 proxy');

  // Source-match status via Sourcify (keyless). Failure => unknown, never "clean".
  let verified = 'unknown';
  try {
    const res = await fetchFn(
      `https://sourcify.dev/server/check-by-addresses?addresses=${addr}&chainIds=${chainId}`);
    const rows = await res.json();
    const status = Array.isArray(rows) ? rows[0]?.status : null;
    verified = status === 'exact_match' ? 'exact' : status === 'partial_match' ? 'partial'
      : status === 'false' || status === false ? 'none' : 'unknown';
    ev('verified-source', verified === 'unknown' ? 'unknown' : 'proven', 'Sourcify check-by-addresses', block, String(status));
  } catch (e) {
    ev('verified-source', 'unknown', 'Sourcify check-by-addresses', block, `lookup failed: ${e.message}`);
  }

  // Pair + reserves + LP burned share.
  let pair = { exists: null, address: null, reserveBNB: null, lpBurnedPct: null, lpLockedPct: null };
  try {
    const pairHex = await call(cfg.factory,
      callData(GET_PAIR, encodeAddress(addr), encodeAddress(cfg.wbnb)));
    const pairAddr = decodeAddress(pairHex);
    if (!pairAddr || pairAddr === ZERO_ADDRESS) {
      pair = { ...pair, exists: false };
      ev('pair-liquidity', 'proven', 'PancakeSwap factory getPair', block, 'no pair');
    } else {
      const [reservesHex, token0Hex, lpSupplyHex, lpDeadHex, lpZeroHex] = await Promise.all([
        tryCall(pairAddr, callData(READ_SELECTORS.getReserves)),
        tryCall(pairAddr, callData(READ_SELECTORS.token0)),
        tryCall(pairAddr, callData(READ_SELECTORS.totalSupply)),
        tryCall(pairAddr, callData(READ_SELECTORS.balanceOf, encodeAddress(DEAD_ADDRESS))),
        tryCall(pairAddr, callData(READ_SELECTORS.balanceOf, encodeAddress(ZERO_ADDRESS))),
      ]);
      let reserveBNB = null;
      if (reservesHex && reservesHex.length >= 130) {
        const r0 = BigInt('0x' + reservesHex.slice(2, 66));
        const r1 = BigInt('0x' + reservesHex.slice(66, 130));
        const token0 = decodeAddress(token0Hex);
        const wbnbReserve = token0 === cfg.wbnb.toLowerCase() ? r0 : r1;
        reserveBNB = Number(wbnbReserve) / 1e18;
      }
      let lpBurnedPct = null;
      const lpSupply = decodeUint(lpSupplyHex);
      if (lpSupply && lpSupply > 0n) {
        const burned = (decodeUint(lpDeadHex) || 0n) + (decodeUint(lpZeroHex) || 0n);
        lpBurnedPct = Number((burned * 10000n) / lpSupply) / 100;
      }
      pair = { exists: true, address: pairAddr, reserveBNB, lpBurnedPct, lpLockedPct: null };
      ev('pair-liquidity', reserveBNB === null ? 'unknown' : 'proven', 'pair getReserves', block,
         `pair ${pairAddr}, reserve ${reserveBNB} BNB, LP burned ${lpBurnedPct}% (locker share unknown)`);
    }
  } catch (e) {
    ev('pair-liquidity', 'unknown', 'PancakeSwap factory getPair', block, `failed: ${e.message}`);
  }

  // Exit simulation: router quote round-trip per size, plus a live
  // eth_simulateV1 buy->approve->sell round-trip that measures applied
  // transfer tax and sell-revert (honeypot) behaviour. Simulation only:
  // no transaction, wallet, or funds. Failure => tax stays 'unknown'.
  const exitSim = { honeypot: null, method: 'router getAmountsOut quotes + eth_simulateV1 round-trip (0.1 BNB)', sizes: [] };
  let tax = { buyPct: null, sellPct: null };
  if (pair.exists) {
    for (const size of SIZES_BNB) {
      try {
        const inWei = BigInt(Math.round(size * 1e18));
        const path = (a, b) => encodeUint(64) + encodeUint(2) + encodeAddress(a) + encodeAddress(b);
        const buyHex = await call(cfg.router, callData(GET_AMOUNTS_OUT, encodeUint(inWei), path(cfg.wbnb, addr)));
        const buy = decodeUintArray(buyHex);
        const tokens = buy?.[1];
        if (!tokens || tokens === 0n) { exitSim.sizes.push({ inBNB: size, outBNB: 0, ok: false }); continue; }
        const sellHex = await call(cfg.router, callData(GET_AMOUNTS_OUT, encodeUint(tokens), path(addr, cfg.wbnb)));
        const sell = decodeUintArray(sellHex);
        exitSim.sizes.push({ inBNB: size, outBNB: sell?.[1] ? Number(sell[1]) / 1e18 : 0, ok: Boolean(sell?.[1]) });
      } catch {
        exitSim.sizes.push({ inBNB: size, outBNB: 0, ok: false });
      }
    }
    const anyOk = exitSim.sizes.some((s) => s.ok);
    ev('exit-simulation', anyOk ? 'proven' : 'unknown', exitSim.method, block,
       exitSim.sizes.map((s) => `${s.inBNB}->${s.outBNB.toFixed(4)}`).join(' '));
    try {
      const rt = await simulateRoundTrip({ rpc, call, token: addr, cfg, atBlock });
      exitSim.honeypot = rt.honeypot;
      exitSim.roundTrip = rt;
      tax = { buyPct: rt.buyTaxPct, sellPct: rt.sellTaxPct };
      ev('tax', rt.buyTaxPct === null && rt.sellTaxPct === null ? 'unknown' : 'proven',
        'eth_simulateV1 buy->approve->sell round-trip', block,
        `buy tax ${rt.buyTaxPct}% sell tax ${rt.sellTaxPct}% net out ${rt.netOutBNB} BNB for 0.1 in`);
      ev('honeypot', rt.honeypot === null ? 'unknown' : 'proven',
        'eth_simulateV1 sell leg', block,
        rt.honeypot ? `sell leg failed${rt.sellError ? ': ' + rt.sellError : ''}` : 'sell leg succeeded in simulation');
    } catch (e) {
      ev('tax', 'unknown', 'eth_simulateV1 round-trip', block, `simulation failed: ${e.message}`);
      ev('honeypot', 'unknown', 'eth_simulateV1 sell leg', block, 'not proven');
    }
  } else {
    ev('exit-simulation', 'unknown', exitSim.method, block, 'no pair to simulate against');
  }

  return {
    address: addr, chainId, block, simulated: false, metadata, codeExists,
    selectorsFound: isProxy
      ? [...selectorsFound, { sig: 'EIP-1967 proxy', selector: 'eip1967', power: 'upgrade', severity: 'high' }]
      : selectorsFound,
    owner, renounced, paused, verified, proxyImpl: isProxy ? proxyImpl : null,
    pair, tax, exitSim, evidence,
  };
}

export async function checkToken({ fixture, policy, sizeBNB, ...rest } = {}) {
  const facts = fixture
    ? structuredClone(FIXTURES[fixture] || (() => { throw new Error(`unknown fixture: ${fixture}`); })())
    : await gatherFacts(rest);
  const scored = scoreFacts(facts, policy);
  const requested = typeof sizeBNB === 'number' ? sizeBNB : null;
  const sizeVerdict = requested === null ? null
    : requested <= scored.exit.maxSafeSizeBNB && scored.verdict !== 'BLOCK' ? 'within-safe-size'
    : 'exceeds-safe-size';
  return {
    address: facts.address, chainId: facts.chainId, block: facts.block,
    simulated: Boolean(facts.simulated),
    verdict: scored.verdict, score: scored.score, confidence: scored.confidence,
    caps: scored.caps, reasons: scored.reasons,
    maxSafeSizeBNB: scored.exit.maxSafeSizeBNB,
    requestedSizeBNB: requested, sizeVerdict,
    exitSizes: scored.exit.sizes.map((s) => ({
      inBNB: s.inBNB, outBNB: Number(s.outBNB.toFixed(6)),
      netOutBNB: Number(s.outBNB.toFixed(6)), lossPct: Number(s.lossPct.toFixed(2)), ok: s.ok !== false,
    })),
    policy: scored.policy, facts,
    disclaimer: 'Read-only safety signal, not financial advice. Unknown probes lower confidence; they are never treated as clean.',
  };
}
export { DEFAULT_POLICY };
