import { checkToken, createTransport, buildRoutingReport, routingReportMarkdown, snapshotOf, diffSnapshots } from '/src/index.js';

const $ = (id) => document.getElementById(id);
let lang = 'id';
const I18N = {
  en: { tagline: 'Deterministic BSC token safety verdicts — investigation queries routed through the Nym mixnet, fail-closed. Not a generic RPC proxy: the value is the verdict, exit simulation, and agent guard.',
    address: 'BEP-20 token address', size: 'Position size (BNB)', chain: 'Chain', check: 'Check via mixnet',
    demo: 'Simulated demo:', tunnelNote: '— tunnel failure blocks the request; never silently direct.',
    exit: 'Exit simulation — net out per size', reasons: 'Reasons (deterministic policy in code)',
    evidence: 'Per-probe evidence', watch: 'Save to local watchlist', export: 'Export report (redacted JSON)',
    rrNote: 'Nym 4-part format: outbound flows, source-IP check, bypass check (CSP in browser), latency. Direct IP redacted.',
    watchlist: 'Local watchlist', watchNote: 'Stored only on this device (localStorage). Recheck to see owner/tax/pause/LP/liquidity changes.',
    disclaimer: 'Read-only safety signal, not financial advice. The mixnet hides your IP and IP↔token↔timing linkage; request contents remain visible to the RPC destination. Unknown probes lower confidence, never count as clean.' },
};
$('lang').onclick = () => {
  lang = lang === 'id' ? 'en' : 'id';
  $('lang').textContent = lang === 'id' ? 'EN' : 'ID';
  if (lang === 'en') document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.dataset.id = el.textContent; el.textContent = I18N.en[el.dataset.i18n] || el.textContent;
  }); else document.querySelectorAll('[data-i18n]').forEach((el) => { if (el.dataset.id) el.textContent = el.dataset.id; });
};

let transport = null;
let lastResult = null;
const setTunnel = (s) => { $('tunnel-state').textContent = s; };

async function shieldedTransport() {
  if (transport?.mode === 'shielded' && transport.state === 'ready') return transport;
  const { setupMixTunnel, mixFetch } = await import('@nymproject/mix-fetch');
  transport = createTransport({
    mode: 'shielded', mixFetchImpl: mixFetch,
    setupImpl: () => setupMixTunnel({ disableCoverTraffic: true, disablePoissonTraffic: true }),
  });
  setTunnel('connecting… (mixnet tunnel setup can take ~30–60s)');
  await transport.start();
  setTunnel(`ready (setup ${transport.setupMs} ms)`);
  return transport;
}

function render(result, report) {
  lastResult = result;
  $('result').hidden = false;
  const v = $('verdict'); v.textContent = result.verdict; v.className = 'verdict ' + result.verdict;
  $('score').textContent = `score ${result.score}/100 · confidence ${result.confidence}`;
  $('sim').hidden = !result.simulated;
  $('token-line').textContent =
    `${result.facts.metadata?.name || ''} (${result.facts.metadata?.symbol || '?'}) ${result.address} · chain ${result.chainId} · block ${result.block}` +
    (result.requestedSizeBNB != null ? ` · size ${result.requestedSizeBNB} BNB: ${result.sizeVerdict}` : '');
  $('exit-body').innerHTML = result.exitSizes.map((s) =>
    `<tr><td>${s.inBNB}</td><td>${s.netOutBNB}</td><td>${s.lossPct}</td><td>${s.ok ? '' : 'FAILED'}</td></tr>`).join('');
  $('maxsafe').textContent = `maxSafeSize: ${result.maxSafeSizeBNB} BNB`;
  $('reasons').innerHTML = result.reasons.map((r) => `<li>${r}</li>`).join('');
  $('evidence-body').innerHTML = result.facts.evidence.map((e) =>
    `<tr><td>${e.probe}</td><td>${e.status}</td><td>${e.raw}</td><td>${e.source}</td></tr>`).join('');
  $('routing').textContent = routingReportMarkdown(report);
  renderWatchlist();
}

async function run({ fixture } = {}) {
  $('error').hidden = true;
  try {
    const t = fixture ? createTransport({ mode: 'simulated' }) : await shieldedTransport();
    if (fixture) setTunnel('simulated demo — no network');
    const result = await checkToken({
      address: $('address').value.trim() || undefined, fixture,
      chainId: Number($('chain').value), sizeBNB: Number($('size').value) || undefined,
      fetchFn: t.fetchFn,
    });
    let ipCheck = null;
    if (!fixture) {
      try { ipCheck = { viaMixnet: (await (await t.fetchFn('https://api.ipify.org?format=json')).json()).ip, direct: null }; }
      catch { ipCheck = { viaMixnet: null, direct: null }; }
    }
    const report = buildRoutingReport({
      transport: t, ipCheck,
      bypassCheck: { method: 'browser CSP connect-src (see page meta)', note: 'clearnet destinations not in connect-src are blocked by the browser' },
    });
    result.routing = report;
    render(result, report);
  } catch (e) {
    $('error').textContent = e.message; $('error').hidden = false;
    if (transport) setTunnel(transport.state + ' — fail-closed, request blocked');
  }
}
$('check').onclick = () => run();
document.querySelectorAll('[data-fixture]').forEach((b) => { b.onclick = () => run({ fixture: b.dataset.fixture }); });

const WATCH_KEY = 'shielded-watchlist-v1';
const loadWatch = () => JSON.parse(localStorage.getItem(WATCH_KEY) || '{}');
function renderWatchlist() {
  const store = loadWatch();
  $('watchlist').innerHTML = Object.values(store).map((s) =>
    `<li>${s.address} — ${s.verdict} ${s.score}/100 · owner ${s.owner || '?'} · LP reserve ${s.reserveBNB ?? '?'} BNB · ${s.at}</li>`).join('')
    || '<li>—</li>';
}
$('watch').onclick = () => {
  if (!lastResult) return;
  const store = loadWatch();
  const snap = snapshotOf(lastResult);
  if (store[snap.address]) {
    const diff = diffSnapshots(store[snap.address], snap);
    $('diff').hidden = false;
    $('diff-body').textContent = JSON.stringify(diff, null, 2);
  }
  store[snap.address] = snap;
  localStorage.setItem(WATCH_KEY, JSON.stringify(store));
  renderWatchlist();
};
$('export').onclick = () => {
  if (!lastResult) return;
  const blob = new Blob([JSON.stringify(lastResult, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'shielded-safety-report.json'; a.click();
  URL.revokeObjectURL(a.href);
};
renderWatchlist();
