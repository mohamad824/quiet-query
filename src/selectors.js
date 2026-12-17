// Function selectors (first 4 bytes of keccak256(signature)) for owner-power
// leads. A selector present in bytecode is a LEAD, not proof the function is
// reachable or owner-gated; the engine labels it as such in evidence.
// Selector values cross-checked against the MIT bsc-contract-audit rubric.
export const OWNER_POWER_SELECTORS = [
  { sig: 'mint(address,uint256)', selector: '40c10f19', power: 'mint', severity: 'high' },
  { sig: 'mint(uint256)', selector: 'a0712d68', power: 'mint', severity: 'high' },
  { sig: 'blacklist(address)', selector: 'f9f92be4', power: 'blacklist', severity: 'high' },
  { sig: 'addBlacklist(address)', selector: '9cfe42da', power: 'blacklist', severity: 'high' },
  { sig: 'setBlacklist(address,bool)', selector: '153b0d1e', power: 'blacklist', severity: 'high' },
  { sig: 'setBots(address,bool)', selector: '13b2a23e', power: 'blacklist', severity: 'medium' },
  { sig: 'pause()', selector: '8456cb59', power: 'pause', severity: 'high' },
  { sig: 'setTax(uint256,uint256)', selector: '667f6526', power: 'setTax', severity: 'high' },
  { sig: 'setFees(uint256,uint256)', selector: '0b78f9c0', power: 'setTax', severity: 'high' },
  { sig: 'setFee(uint256,uint256)', selector: '52f7c988', power: 'setTax', severity: 'high' },
  { sig: 'setMaxTxAmount(uint256)', selector: 'ec28438a', power: 'maxTx', severity: 'medium' },
  { sig: 'setMaxTxPercent(uint256)', selector: 'd543dbeb', power: 'maxTx', severity: 'medium' },
  { sig: 'upgradeTo(address)', selector: '3659cfe6', power: 'upgrade', severity: 'high' },
  { sig: 'upgradeToAndCall(address,bytes)', selector: '4f1ef286', power: 'upgrade', severity: 'high' },
];
export const READ_SELECTORS = {
  name: '06fdde03', symbol: '95d89b41', decimals: '313ce567',
  totalSupply: '18160ddd', owner: '8da5cb5b', paused: '5c975abb',
  balanceOf: '70a08231', getReserves: '0902f1ac', token0: '0dfe1681', token1: 'd21220a7',
};
export const EIP1967_IMPL_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
export const DEAD_ADDRESS = '0x000000000000000000000000000000000000dead';

export function scanSelectors(bytecodeHex) {
  const code = String(bytecodeHex || '').toLowerCase().replace(/^0x/, '');
  if (!code || code === '0') return [];
  return OWNER_POWER_SELECTORS.filter((s) => code.includes(s.selector))
    .map(({ sig, selector, power, severity }) => ({ sig, selector, power, severity }));
}
