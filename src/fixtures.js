// Simulated fixtures: deterministic demo/test tokens. Clearly labelled
// simulated everywhere they surface; they never pretend to be live chain data.
const ev = (probe, status, raw) => ({ probe, status, source: 'fixture (simulated)', block: 0, raw });
export const FIXTURES = {
  safe: {
    label: 'Simulated safe token', address: '0x0000000000000000000000000000000000005afe',
    chainId: 97, block: 0, simulated: true,
    metadata: { name: 'Simulated Safe', symbol: 'SAFE', decimals: 18, totalSupply: '1000000000000000000000000' },
    codeExists: true, selectorsFound: [], owner: '0x0000000000000000000000000000000000000000',
    renounced: true, paused: false, verified: 'exact', proxyImpl: null,
    pair: { exists: true, address: '0x0000000000000000000000000000000000009a11', reserveBNB: 120, lpBurnedPct: 95, lpLockedPct: 0 },
    tax: { buyPct: 0, sellPct: 0 },
    exitSim: { honeypot: false, method: 'fixture round-trip', sizes: [
      { inBNB: 0.01, outBNB: 0.0098, ok: true }, { inBNB: 0.1, outBNB: 0.097, ok: true },
      { inBNB: 0.5, outBNB: 0.475, ok: true }, { inBNB: 1, outBNB: 0.93, ok: true }] },
    evidence: [ev('metadata','proven','SAFE'), ev('bytecode-selectors','proven','none'),
      ev('owner','proven','renounced'), ev('verified-source','proven','exact_match'),
      ev('pair-liquidity','proven','120 BNB'), ev('exit-simulation','proven','round-trip ok')],
  },
  honeypot: {
    label: 'Simulated honeypot', address: '0x000000000000000000000000000000000000beef',
    chainId: 97, block: 0, simulated: true,
    metadata: { name: 'Simulated Honeypot', symbol: 'HONEY', decimals: 18, totalSupply: '1000000000000000000000000000' },
    codeExists: true,
    selectorsFound: [
      { sig: 'blacklist(address)', selector: 'f9f92be4', power: 'blacklist', severity: 'high' },
      { sig: 'setTax(uint256,uint256)', selector: '667f6526', power: 'setTax', severity: 'high' }],
    owner: '0x1111111111111111111111111111111111111111', renounced: false, paused: false,
    verified: 'none', proxyImpl: null,
    pair: { exists: true, address: '0x0000000000000000000000000000000000009a12', reserveBNB: 2, lpBurnedPct: 0, lpLockedPct: 0 },
    tax: { buyPct: 5, sellPct: 100 },
    exitSim: { honeypot: true, method: 'fixture round-trip: sell reverts', sizes: [
      { inBNB: 0.01, outBNB: 0, ok: false }, { inBNB: 0.1, outBNB: 0, ok: false },
      { inBNB: 0.5, outBNB: 0, ok: false }, { inBNB: 1, outBNB: 0, ok: false }] },
    evidence: [ev('metadata','proven','HONEY'), ev('bytecode-selectors','proven','blacklist,setTax'),
      ev('owner','proven','active'), ev('verified-source','proven','none'),
      ev('pair-liquidity','proven','2 BNB'), ev('exit-simulation','proven','sell reverts')],
  },
  ownerActive: {
    label: 'Simulated owner-active token', address: '0x0000000000000000000000000000000000000bad',
    chainId: 97, block: 0, simulated: true,
    metadata: { name: 'Simulated Owner Active', symbol: 'OWNR', decimals: 18, totalSupply: '500000000000000000000000' },
    codeExists: true,
    selectorsFound: [
      { sig: 'mint(address,uint256)', selector: '40c10f19', power: 'mint', severity: 'high' },
      { sig: 'pause()', selector: '8456cb59', power: 'pause', severity: 'high' }],
    owner: '0x2222222222222222222222222222222222222222', renounced: false, paused: false,
    verified: 'none', proxyImpl: null,
    pair: { exists: true, address: '0x0000000000000000000000000000000000009a13', reserveBNB: 40, lpBurnedPct: 60, lpLockedPct: 0 },
    tax: { buyPct: null, sellPct: null },
    exitSim: { honeypot: false, method: 'fixture round-trip', sizes: [
      { inBNB: 0.01, outBNB: 0.0095, ok: true }, { inBNB: 0.1, outBNB: 0.093, ok: true },
      { inBNB: 0.5, outBNB: 0.44, ok: true }, { inBNB: 1, outBNB: 0.82, ok: true }] },
    evidence: [ev('metadata','proven','OWNR'), ev('bytecode-selectors','proven','mint,pause'),
      ev('owner','proven','active'), ev('verified-source','proven','none'),
      ev('pair-liquidity','proven','40 BNB'), ev('exit-simulation','proven','round-trip ok'),
      ev('tax','unknown','transfer tax not measurable in fixture')],
  },
};
export const fixtureNames = Object.keys(FIXTURES);
