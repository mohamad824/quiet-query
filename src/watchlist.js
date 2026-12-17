// Local watchlist diff: catches "safe today, changed tomorrow" — owner,
// tax, pause, LP and liquidity changes between checks. Storage is the
// caller's (localStorage in web, a local file in CLI); never a server.
export function snapshotOf(result) {
  const f = result.facts || result;
  return {
    address: f.address, at: new Date().toISOString(), block: f.block ?? null,
    verdict: result.verdict ?? null, score: result.score ?? null,
    owner: f.owner ?? null, renounced: f.renounced ?? null,
    paused: f.paused ?? null,
    taxBuyPct: f.tax?.buyPct ?? null, taxSellPct: f.tax?.sellPct ?? null,
    powers: [...new Set((f.selectorsFound || []).map((s) => s.power))].sort(),
    reserveBNB: f.pair?.reserveBNB ?? null,
    lpBurnedPct: f.pair?.lpBurnedPct ?? null, lpLockedPct: f.pair?.lpLockedPct ?? null,
    verified: f.verified ?? null,
  };
}

export function diffSnapshots(before, after) {
  const changes = [];
  const add = (field, from, to, severity) => {
    if (JSON.stringify(from) !== JSON.stringify(to)) changes.push({ field, from, to, severity });
  };
  add('owner', before.owner, after.owner, 'critical');
  add('renounced', before.renounced, after.renounced, 'critical');
  add('paused', before.paused, after.paused, after.paused ? 'critical' : 'info');
  add('taxSellPct', before.taxSellPct, after.taxSellPct,
    (after.taxSellPct ?? 0) > (before.taxSellPct ?? 0) ? 'critical' : 'info');
  add('taxBuyPct', before.taxBuyPct, after.taxBuyPct,
    (after.taxBuyPct ?? 0) > (before.taxBuyPct ?? 0) ? 'warning' : 'info');
  add('powers', before.powers, after.powers, 'warning');
  add('verified', before.verified, after.verified, 'warning');
  add('lpBurnedPct', before.lpBurnedPct, after.lpBurnedPct, 'warning');
  add('lpLockedPct', before.lpLockedPct, after.lpLockedPct, 'warning');
  if (typeof before.reserveBNB === 'number' && typeof after.reserveBNB === 'number' &&
      before.reserveBNB > 0 && after.reserveBNB < before.reserveBNB * 0.7) {
    changes.push({ field: 'reserveBNB', from: before.reserveBNB, to: after.reserveBNB, severity: 'critical' });
  } else {
    add('reserveBNB', before.reserveBNB, after.reserveBNB, 'info');
  }
  add('verdict', before.verdict, after.verdict, 'warning');
  add('score', before.score, after.score,
    (after.score ?? 0) < (before.score ?? 0) - 10 ? 'warning' : 'info');
  return { address: after.address, from: before.at, to: after.at, changes,
           alert: changes.some((c) => c.severity === 'critical' || c.severity === 'warning') };
}
