// Deterministic scoring + guard policy. The verdict lives HERE, in auditable
// code with an explicit policy config — never in a prompt. Same facts + same
// policy => same verdict, on every surface (web, CLI, MCP).

export const DEFAULT_POLICY = Object.freeze({
  allowScoreAtLeast: 75,      // score needed for ALLOW
  blockScoreBelow: 40,        // score below this is BLOCK
  minConfidenceForAllow: 0.6, // proven-probe ratio needed for ALLOW
  liquidityFloorBNB: 5,       // pair BNB reserve floor for ALLOW
  maxExitLossPct: 15,         // round-trip loss ceiling for a "safe" size
  maxSizeBNB: 1,              // hard cap the guard will ever bless
  blockOnHoneypot: true,
  blockOnPaused: true,
});

const DEDUCTIONS = {
  unverifiedSource: 20, partialSource: 8, ownerActive: 10,
  mint: 15, blacklist: 15, pause: 10, setTax: 10, maxTx: 5, upgrade: 15,
  noPair: 25, lowLiquidity: 15, lpNotSecured: 10, highExitLoss: 15,
};

export function evaluateExit(exitSim, policy) {
  const sizes = (exitSim?.sizes || []).map((s) => ({
    ...s,
    lossPct: s.inBNB > 0 ? Math.max(0, (1 - s.outBNB / s.inBNB) * 100) : 100,
  }));
  const safe = sizes.filter(
    (s) => s.ok !== false && s.lossPct <= policy.maxExitLossPct && s.inBNB <= policy.maxSizeBNB);
  return {
    sizes,
    maxSafeSizeBNB: safe.length ? Math.max(...safe.map((s) => s.inBNB)) : 0,
    worstLossPct: sizes.length ? Math.max(...sizes.map((s) => s.lossPct)) : null,
  };
}

export function scoreFacts(facts, policy = DEFAULT_POLICY) {
  const p = { ...DEFAULT_POLICY, ...policy };
  const reasons = [];
  const caps = [];
  let score = 100;
  const deduct = (pts, why) => { score -= pts; reasons.push(`-${pts} ${why}`); };
  const cap = (max, why) => { caps.push({ max, why }); reasons.push(`cap ${max}: ${why}`); };

  const powers = new Set((facts.selectorsFound || []).map((s) => s.power));
  if (facts.verified === 'none') deduct(DEDUCTIONS.unverifiedSource, 'source not verified (Sourcify)');
  else if (facts.verified === 'partial') deduct(DEDUCTIONS.partialSource, 'source only partially verified');
  else if (facts.verified === 'unknown') reasons.push('verified-source probe unknown (no deduction, confidence lowered)');

  const ownerActive = facts.owner && !facts.renounced;
  if (ownerActive) deduct(DEDUCTIONS.ownerActive, `owner active (${facts.owner})`);
  for (const power of powers) {
    if (DEDUCTIONS[power]) deduct(DEDUCTIONS[power], `owner-power selector present: ${power} (lead, reachability unproven)`);
  }
  if (facts.verified === 'none' && ownerActive && powers.size > 0) {
    cap(55, 'Sourcify-unmatched source + active owner powers');
  }
  if (facts.codeExists === false) cap(40, 'no contract code at address');
  if (facts.paused === true) cap(40, 'transfers paused');
  if (facts.exitSim?.honeypot === true) cap(40, 'exit simulation failed / honeypot');
  if (facts.pair && facts.pair.exists === false) { deduct(DEDUCTIONS.noPair, 'no DEX pair found'); cap(45, 'no liquidity pair'); }
  const liq = facts.pair?.reserveBNB;
  if (typeof liq === 'number' && liq < p.liquidityFloorBNB) {
    deduct(DEDUCTIONS.lowLiquidity, `pair liquidity ${liq} BNB below floor ${p.liquidityFloorBNB} BNB`);
  }
  const lpSecured = Math.max(facts.pair?.lpBurnedPct ?? -1, facts.pair?.lpLockedPct ?? -1);
  if (facts.pair?.exists && lpSecured >= 0 && lpSecured < 50) {
    deduct(DEDUCTIONS.lpNotSecured, `only ${lpSecured}% LP burned (LP-locker share not probed)`);
  }
  const exit = evaluateExit(facts.exitSim, p);
  const smallest = exit.sizes.length ? exit.sizes.reduce((a, b) => (a.inBNB <= b.inBNB ? a : b)) : null;
  if (smallest && smallest.lossPct > p.maxExitLossPct && facts.exitSim?.honeypot !== true) {
    deduct(DEDUCTIONS.highExitLoss, `round-trip exit loss ${smallest.lossPct.toFixed(1)}% even at smallest size ${smallest.inBNB} BNB`);
  }
  score = Math.max(0, Math.min(100, score));
  for (const c of caps) score = Math.min(score, c.max);

  const probes = facts.evidence || [];
  const proven = probes.filter((e) => e.status === 'proven').length;
  const confidence = probes.length ? proven / probes.length : 0;

  let verdict = 'WARN';
  if ((p.blockOnHoneypot && facts.exitSim?.honeypot === true) ||
      (p.blockOnPaused && facts.paused === true) ||
      score < p.blockScoreBelow || caps.some((c) => c.max <= 40)) {
    verdict = 'BLOCK';
  } else if (
    score >= p.allowScoreAtLeast && confidence >= p.minConfidenceForAllow &&
    (typeof liq !== 'number' || liq >= p.liquidityFloorBNB) && exit.maxSafeSizeBNB > 0) {
    verdict = 'ALLOW';
  }
  if (verdict === 'BLOCK' && exit.maxSafeSizeBNB > 0) {
    exit.maxSafeSizeBNB = 0;
    reasons.push('maxSafeSize forced to 0: verdict BLOCK');
  }
  reasons.push(
    `policy: allow>=${p.allowScoreAtLeast}, block<${p.blockScoreBelow}, ` +
    `confidence ${confidence.toFixed(2)} (min ${p.minConfidenceForAllow}), ` +
    `liquidity floor ${p.liquidityFloorBNB} BNB, max size ${p.maxSizeBNB} BNB, ` +
    `max exit loss ${p.maxExitLossPct}%`);
  return { score, caps, confidence: Number(confidence.toFixed(3)), verdict, reasons, exit, policy: p };
}
