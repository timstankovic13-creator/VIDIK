'use strict';

const crypto = require('crypto');
const net = require('net');
const DATA_DOMAINS = Object.freeze(['problem-outcome','local-baseline','population-equity','intervention-universe','implementation','cost-resource','causal-evidence','constraints-feasibility','geospatial-context','comparator-innovation','outcome-learning']);
const SOURCE_TIERS = Object.freeze({ official_machine_readable:1, official_structured:2, official_publication:3, independent_causal_research:4, comparator_implementation:5, secondary_discovery:6 });
const EVIDENCE_STATUS = Object.freeze(['verified','supported','estimated','potential','blocked']);
const MAX_DEFAULT_BYTES = 25*1024*1024, DEFAULT_MAX_REDIRECTS=5, DEFAULT_REQUEST_TIMEOUT_MS=8000;

let openAireTokenCache = null;
let openAireTokenRequest = null;
async function getOpenAireAccessToken(fetchImpl = globalThis.fetch, now = Date.now) {
  const clientId = process.env.OPENAIRE_CLIENT_ID;
  const clientSecret = process.env.OPENAIRE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return process.env.OPENAIRE_API_TOKEN || null;
  if (openAireTokenCache && openAireTokenCache.expiresAt > now() + 60000) return openAireTokenCache.token;
  if (openAireTokenRequest) return openAireTokenRequest;
  openAireTokenRequest = (async () => {
    const credentials = Buffer.from(clientId + ':' + clientSecret).toString('base64');
    const tokenEndpoints = [
      'https://aai.openaire.eu/oidc/token',
      'https://aai.openaire.eu/auth/realms/openaire/protocol/openid-connect/token'
    ];
    let payload = null;
    let lastStatus = null;
    for (const endpoint of tokenEndpoints) {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { authorization: 'Basic ' + credentials, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: 'grant_type=client_credentials'
      });
      if (!response.ok) {
        lastStatus = response.status;
        // OpenAIRE is migrating its AAI issuer to Keycloak. The legacy MITREid
        // endpoint can return 410 during migration; only then try the documented
        // Keycloak token endpoint. Preserve all other failures as real errors.
        if ((response.status === 404 || response.status === 410) && endpoint === tokenEndpoints[0]) continue;
        throw new Error('openaire-auth-token-http:' + response.status);
      }
      if (typeof response.json === 'function') payload = await response.json();
      else {
        const bytes = await response.arrayBuffer();
        payload = JSON.parse(Buffer.from(bytes).toString('utf8'));
      }
      break;
    }
    if (!payload) throw new Error('openaire-auth-token-http:' + lastStatus);
    if (!payload?.access_token) throw new Error('openaire-auth-token-missing');
    const expiresIn = Number(payload.expires_in) || 3600;
    openAireTokenCache = { token: payload.access_token, expiresAt: now() + Math.max(60, expiresIn - 60) * 1000 };
    return openAireTokenCache.token;
  })();
  try { return await openAireTokenRequest; }
  finally { openAireTokenRequest = null; }
}
function createProviderRequestSlot({ now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), intervalMs = null, overlapInFlightHosts = [], maxInFlightHosts = null, onEvent = null } = {}) {
  const emit = (type, entry, host, extra = {}) => { if (typeof onEvent !== 'function') return; try { onEvent({ type, host, sourceId: entry?.source?.sourceId || null, at: now(), queueDepth: queues.get(host)?.pending.length || 0, ...extra }); } catch (_) {} };
  const lastRequestAt = new Map();
  const queues = new Map();
  const maxInFlightForHost = host => {
    const configured = typeof maxInFlightHosts === 'function' ? maxInFlightHosts(host) : maxInFlightHosts?.[host];
    if (Number.isFinite(configured) && configured >= 1) return Math.max(1, Math.floor(configured));
    // Crossref's polite-pool allowance is a start-rate limit, not a guarantee that
    // concurrent responses are safe. Keep one in-flight response to prevent a 429
    // from opening a shared cooldown that suppresses fallback discovery across cases.
    if (host === 'api.crossref.org') return 1;
    return overlapInFlightHosts.includes(host) ? Infinity : 1;
  };
  function pump(host) {
    const state = queues.get(host);
    if (!state || state.active || (state.inFlight || 0) >= maxInFlightForHost(host)) return;
    while (state.pending.length && state.pending[0].cancelled) state.pending.shift();
    const entry = state.pending.shift();
    if (!entry) {
      if ((state.inFlight || 0) === 0) queues.delete(host);
      return;
    }
    state.active = entry;
    if (entry.onQueuedAbort) entry.signal.removeEventListener('abort', entry.onQueuedAbort);
    const waitMs = Math.max(0, entry.waitInterval - (now() - (lastRequestAt.get(host) ?? -Infinity)));
    let settled = false;
    let abortListener;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      entry.signal?.removeEventListener('abort', abortListener);
      if (error) {
        emit('aborted', entry, host, { reason: String(error?.message || error).slice(0, 120) });
        entry.cancelled = true;
        state.active = null;
        entry.reject(error);
        pump(host);
        return;
      }
      emit('acquired', entry, host, { waitMs: Math.max(0, now() - entry.enqueuedAt), maxInFlight: maxInFlightForHost(host) });
      lastRequestAt.set(host, now());
      const maxInFlight = maxInFlightForHost(host);
      if (maxInFlight > 1) {
        state.active = null;
        state.inFlight = (state.inFlight || 0) + 1;
        let released = false;
        entry.resolve(() => {
          if (released) return;
          released = true;
          state.inFlight = Math.max(0, (state.inFlight || 0) - 1);
          emit('released', entry, host, { overlap: true, maxInFlight });
          pump(host);
        });
        pump(host);
      } else {
        // Public Crossref query access is single-flight; the slot is held until
        // the response body has been consumed and retrieve() releases it.
        let released = false;
        entry.resolve(() => {
          if (released) return;
          emit('released', entry, host, { overlap: false, maxInFlight: 1 });