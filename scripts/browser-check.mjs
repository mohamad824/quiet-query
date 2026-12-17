// Headless-Chromium proof harness (CDP, no extra deps).
// Usage: CHROME_BIN=... node browser-check.mjs <url> <token> <chain> <timeoutSec>
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, token, chain = '97', timeoutSec = '300'] = process.argv.slice(2);
const chromeBin = process.env.CHROME_BIN;
const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'chrome-profile-'));
const args = [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', 'about:blank',
];
if (process.env.CHROME_PROXY) args.splice(4, 0, `--proxy-server=${process.env.CHROME_PROXY}`, '--proxy-bypass-list=127.0.0.1;localhost');
// VM egress proxy MITMs TLS with a local CA Chrome's profile does not trust;
// harness-only flag, not a product requirement (real browsers use public CAs).
if (process.env.CHROME_IGNORE_CERT) args.push('--ignore-certificate-errors');
const chrome = spawn(chromeBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr += d; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function cdpWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('CDP endpoint never came up: ' + chromeErr.slice(-500));
}

const ws = new WebSocket(await cdpWsUrl());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0;
const pending = new Map();
const consoleLog = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.consoleAPICalled') {
    consoleLog.push(msg.params.type + ': ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    consoleLog.push('EXCEPTION: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text));
  }
  if (msg.method === 'Log.entryAdded') consoleLog.push('LOG ' + msg.params.entry.level + ': ' + msg.params.entry.text);
  if (msg.method === 'Network.loadingFailed') consoleLog.push('NETFAIL ' + msg.params.errorText + ' ' + (msg.params.blockedReason || '') + ' ' + (msg.params.corsErrorStatus?.corsError || ''));
  if (msg.method === 'Network.responseReceived') consoleLog.push('NET ' + msg.params.response.status + ' ' + msg.params.response.url.slice(0, 120));
};
const send = (method, params = {}) => new Promise((res) => {
  const id = ++seq; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  return r.result?.result?.value;
};

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
ws.addEventListener?.('message', () => {});
const t0 = Date.now();
await send('Page.navigate', { url });
await sleep(3000);
console.log('title:', await evaluate('document.title'));
console.log('crossOriginIsolated:', await evaluate('window.crossOriginIsolated'));
if (process.env.DEBUG_FETCH) {
  console.log('page fetch validator:', await evaluate(`fetch('https://validator.nymtech.net/api/v2/unstable/nym-nodes/skimmed/entry-gateways?page=0&output=bincode').then(async r => r.status + ' bytes=' + (await r.arrayBuffer()).byteLength).catch(e => 'ERR ' + e.message)`));
  console.log('page fetch ipify:', await evaluate(`fetch('https://api.ipify.org?format=json').then(r => r.text()).catch(e => 'ERR ' + e.message)`));
}
await evaluate(`document.getElementById('address').value = ${JSON.stringify(token)};
  document.getElementById('chain').value = ${JSON.stringify(chain)};
  document.getElementById('check').click(); 'clicked'`);
const deadline = Date.now() + Number(timeoutSec) * 1000;
let last = '';
while (Date.now() < deadline) {
  await sleep(5000);
  const state = await evaluate(`JSON.stringify({
    tunnel: document.getElementById('tunnel-state').textContent,
    error: document.getElementById('error').hidden ? null : document.getElementById('error').textContent,
    verdict: document.getElementById('result').hidden ? null : document.getElementById('verdict').textContent,
    score: document.getElementById('result').hidden ? null : document.getElementById('score').textContent,
    tokenLine: document.getElementById('result').hidden ? null : document.getElementById('token-line').textContent,
  })`);
  if (state !== last) { console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, state); last = state; }
  const parsed = JSON.parse(state);
  if (parsed.verdict || parsed.error) break;
}
console.log('--- routing report (browser DOM) ---');
console.log(await evaluate(`document.getElementById('routing').textContent`));
console.log('--- console/log ---');
console.log(consoleLog.slice(-30).join('\n') || '(empty)');
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
