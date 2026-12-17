// Fail-closed transport. In shielded mode a request either travels through
// the mixnet tunnel or it does not travel at all — there is NO silent
// fallback to a direct connection, ever. Direct mode exists only as an
// explicit, labelled comparison path (e.g. IP echo), never as a fallback.
// Proven tunnel options (17 Dec 2026, docs/SPIKE.md): cover + Poisson
// traffic ON with generous timeouts. Earlier default-timeout runs timed
// out; with connectTimeoutMs 240s / iprAttemptTimeoutMs 45s the full
// mixnet defaults complete. No silent downgrade: if this config fails,
// requests fail closed rather than weakening privacy unannounced.
export const TUNNEL_OPTS = {
  disableCoverTraffic: false,
  disablePoissonTraffic: false,
  connectTimeoutMs: 240000,
  iprMaxAttempts: 8,
  iprAttemptTimeoutMs: 45000,
};

export class ShieldedTransportError extends Error {
  constructor(message) { super(message); this.name = 'ShieldedTransportError'; this.code = 'FAIL_CLOSED'; }
}

export function createTransport({
  mode = 'shielded',            // 'shielded' | 'direct' | 'simulated'
  mixFetchImpl = null,          // injected @nymproject/mix-fetch mixFetch
  setupImpl = null,             // injected setupMixTunnel
  directFetch = (...a) => fetch(...a),
} = {}) {
  let state = mode === 'shielded' ? 'not-started' : mode;
  let setupMs = null;
  const flows = [];
  const record = (url, route, ms, ok, note) => {
    let host = 'unknown';
    try { host = new URL(url).host; } catch { /* keep unknown */ }
    flows.push({ host, route, ms, ok, ...(note ? { note } : {}) });
  };

  async function start() {
    if (mode !== 'shielded') return { state, setupMs };
    if (!setupImpl || !mixFetchImpl) {
      state = 'failed';
      throw new ShieldedTransportError('shielded mode requires mixnet implementations; refusing direct fallback');
    }
    state = 'connecting';
    const t0 = Date.now();
    try {
      await setupImpl();
      setupMs = Date.now() - t0;
      state = 'ready';
    } catch (e) {
      setupMs = Date.now() - t0;
      state = 'failed';
      throw new ShieldedTransportError(`mixnet tunnel setup failed (${e?.message || e}); requests blocked, no direct fallback`);
    }
    return { state, setupMs };
  }

  async function fetchFn(url, init) {
    const t0 = Date.now();
    if (mode === 'simulated') {
      record(url, 'blocked-simulated', 0, false, 'simulated mode: no network');
      throw new ShieldedTransportError('simulated mode: network request blocked by design');
    }
    if (mode === 'direct') {
      try {
        const res = await directFetch(url, init);
        record(url, 'clearnet-explicit', Date.now() - t0, true, 'explicit direct comparison only');
        return res;
      } catch (e) { record(url, 'clearnet-explicit', Date.now() - t0, false); throw e; }
    }
    // shielded
    if (state !== 'ready') {
      record(url, 'blocked-fail-closed', 0, false, `tunnel state: ${state}`);
      throw new ShieldedTransportError(`mixnet tunnel not ready (state: ${state}); request blocked, no direct fallback`);
    }
    try {
      const res = await mixFetchImpl(url, init);
      record(url, 'mixnet', Date.now() - t0, true);
      return res;
    } catch (e) {
      record(url, 'mixnet', Date.now() - t0, false, String(e?.message || e));
      throw e;
    }
  }

  // Explicit, labelled direct fetch for IP comparison only. Callers must
  // surface that this one request is clearnet in the Routing Report.
  async function directCompare(url, init) {
    const t0 = Date.now();
    const res = await directFetch(url, init);
    record(url, 'clearnet-explicit', Date.now() - t0, true, 'IP comparison only, user-visible');
    return res;
  }

  return {
    mode, start, fetchFn, directCompare,
    get state() { return state; },
    get setupMs() { return setupMs; },
    flows: () => [...flows],
    _setStateForTest(s) { state = s; },
  };
}
