// Live tax/honeypot probe via eth_simulateV1: a full buy -> approve -> sell
// round-trip executed by the RPC node in simulation only. No transaction is
// sent, no wallet or funds are involved; the sender is a throwaway address
// whose balance exists only inside the simulation state override.
// This measures what router quotes cannot: transfer tax actually applied,
// and whether the sell leg reverts (honeypot behaviour).
import { encodeAddress, encodeUint, callData, decodeUint, decodeUintArray } from './abi.js';
import { READ_SELECTORS } from './selectors.js';

const SIM_SENDER = '0x0000000000000000000000000000000000c0ffee';
const BUY_FEE_ON_TRANSFER = 'b6f9de95'; // swapExactETHForTokensSupportingFeeOnTransferTokens(uint256,address[],address,uint256)
const SELL_FEE_ON_TRANSFER = '5c11d795'; // swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)
const APPROVE = '095ea7b3'; // approve(address,uint256)
const GET_AMOUNTS_OUT = 'd06ca61f';
const DEADLINE = 9999999999n;
const BUY_WEI = 10n ** 17n; // 0.1 BNB simulated buy

const pathTail = (a, b) => encodeUint(2) + encodeAddress(a) + encodeAddress(b);

export function buildSimCalls({ token, wbnb, router, sellAmount = null }) {
  const buy = {
    from: SIM_SENDER, to: router, value: '0x' + BUY_WEI.toString(16),
    data: callData(BUY_FEE_ON_TRANSFER, encodeUint(0), encodeUint(128),
      encodeAddress(SIM_SENDER), encodeUint(DEADLINE), ...[pathTail(wbnb, token)]),
  };
  const balanceOf = (t) => ({
    from: SIM_SENDER, to: t,
    data: callData(READ_SELECTORS.balanceOf, encodeAddress(SIM_SENDER)),
  });
  if (sellAmount === null) return [buy, balanceOf(token)];
  return [
    buy,
    { from: SIM_SENDER, to: token,
      data: callData(APPROVE, encodeAddress(router), encodeUint((1n << 256n) - 1n)) },
    { from: SIM_SENDER, to: router,
      data: callData(SELL_FEE_ON_TRANSFER, encodeUint(sellAmount), encodeUint(0),
        encodeUint(160), encodeAddress(SIM_SENDER), encodeUint(DEADLINE),
        ...[pathTail(token, wbnb)]) },
    balanceOf(wbnb),
    balanceOf(token),
  ];
}

// Pure interpretation, unit-testable without a network.
export function interpretRoundTrip({ quoteBuyTokens, receivedTokens, quoteSellWbnb, receivedWbnb, buyStatus, sellStatus }) {
  const pct = (got, want) => (want && want > 0n && got !== null)
    ? Math.max(0, Math.round((1 - Number(got) / Number(want)) * 10000) / 100) : null;
  const buyOk = buyStatus === '0x1' && receivedTokens !== null && receivedTokens > 0n;
  const sellOk = sellStatus === '0x1' && receivedWbnb !== null && receivedWbnb > 0n;
  return {
    buyOk, sellOk,
    honeypot: buyOk ? !sellOk : null,
    buyTaxPct: buyOk ? pct(receivedTokens, quoteBuyTokens) : null,
    sellTaxPct: sellOk ? pct(receivedWbnb, quoteSellWbnb) : null,
  };
}

export async function simulateRoundTrip({ rpc, call, token, cfg, atBlock }) {
  const quote = async (amountIn, a, b) => {
    const hex = await call(cfg.router, callData(GET_AMOUNTS_OUT, encodeUint(amountIn),
      encodeUint(64), ...[pathTail(a, b)]));
    return decodeUintArray(hex)?.[1] ?? null;
  };
  const balanceBefore = async (t) => decodeUint(
    await call(t, callData(READ_SELECTORS.balanceOf, encodeAddress(SIM_SENDER)))) ?? 0n;
  const [tokenBefore, wbnbBefore, quoteBuyTokens] = await Promise.all([
    balanceBefore(token), balanceBefore(cfg.wbnb), quote(BUY_WEI, cfg.wbnb, token),
  ]);
  const simulate = (calls) => rpc('eth_simulateV1', [{
    blockStateCalls: [{
      stateOverrides: { [SIM_SENDER]: { balance: '0x' + (10n ** 18n).toString(16) } },
      calls,
    }],
  }, atBlock]);

  const sim1 = await simulate(buildSimCalls({ token, wbnb: cfg.wbnb, router: cfg.router }));
  const calls1 = sim1?.[0]?.calls ?? [];
  const receivedTokens = calls1[1] ? (decodeUint(calls1[1].returnData) ?? 0n) - tokenBefore : null;
  if (!receivedTokens || receivedTokens <= 0n) {
    return { ...interpretRoundTrip({ quoteBuyTokens, receivedTokens,
      quoteSellWbnb: null, receivedWbnb: null,
      buyStatus: calls1[0]?.status, sellStatus: null }),
      receivedTokens: receivedTokens?.toString() ?? null, receivedWbnb: null };
  }
  const quoteSellWbnb = await quote(receivedTokens, token, cfg.wbnb);
  const sim2 = await simulate(buildSimCalls({
    token, wbnb: cfg.wbnb, router: cfg.router, sellAmount: receivedTokens }));
  const calls2 = sim2?.[0]?.calls ?? [];
  const receivedWbnb = calls2[3] ? (decodeUint(calls2[3].returnData) ?? 0n) - wbnbBefore : null;
  return {
    ...interpretRoundTrip({ quoteBuyTokens, receivedTokens, quoteSellWbnb,
      receivedWbnb, buyStatus: calls2[0]?.status, sellStatus: calls2[2]?.status }),
    receivedTokens: receivedTokens.toString(),
    receivedWbnb: receivedWbnb?.toString() ?? null,
    netOutBNB: receivedWbnb ? Number(receivedWbnb) / 1e18 : null,
    sellError: calls2[2]?.error?.message ?? null,
  };
}
