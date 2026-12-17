// Minimal ABI helpers for the exact calls this engine makes. No dependency.
export const pad32 = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
export const encodeAddress = (addr) => pad32(String(addr).toLowerCase());
export const encodeUint = (n) => pad32(BigInt(n).toString(16));
export function callData(selector, ...encodedArgs) {
  return '0x' + selector + encodedArgs.join('');
}
export function decodeUint(hex) {
  if (!hex || hex === '0x') return null;
  try { return BigInt(hex); } catch { return null; }
}
export function decodeBool(hex) {
  const v = decodeUint(hex);
  return v === null ? null : v !== 0n;
}
export function decodeAddress(hex) {
  if (!hex || hex.length < 42) return null;
  return '0x' + hex.slice(-40).toLowerCase();
}
export function decodeString(hex) {
  if (!hex || hex === '0x') return null;
  try {
    const body = hex.slice(2);
    const offset = Number(BigInt('0x' + body.slice(0, 64))) * 2;
    const len = Number(BigInt('0x' + body.slice(offset, offset + 64)));
    const bytes = body.slice(offset + 64, offset + 64 + len * 2);
    return new TextDecoder().decode(
      Uint8Array.from(bytes.match(/../g) || [], (b) => parseInt(b, 16)));
  } catch { return null; }
}
export function decodeUintArray(hex) {
  if (!hex || hex === '0x') return null;
  try {
    const body = hex.slice(2);
    const offset = Number(BigInt('0x' + body.slice(0, 64))) * 2;
    const len = Number(BigInt('0x' + body.slice(offset, offset + 64)));
    const out = [];
    for (let i = 0; i < len; i++) {
      out.push(BigInt('0x' + body.slice(offset + 64 + i * 64, offset + 128 + i * 64)));
    }
    return out;
  } catch { return null; }
}
export const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || ''));
