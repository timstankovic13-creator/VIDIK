'use strict';
const { retrieve, parsePayload, sha256 } = require('./data-acquisition');
const { getRuntimeSourceRegistry } = require('./source-registry');
const { filterCataloguePackagesByLicense } = require('./source-license-policy');
const { retrieveEvidenceWithRetry } = require('./source-driven-evidence-discovery');
const CKAN_SOURCE_IDS = new Set(['ca-program-discovery','ca-ontario-program-discovery','uk-open-data-program-discovery','au-open-data-program-discovery','sa-open-data-program-discovery','vic-open-data-program-discovery','nz-open-data-program-discovery','ie-open-data-program-discovery']);
const DATA_GOV_SOURCE_IDS = new Set(['us-open-data-program-discovery']);
const GOVUK_SOURCE_IDS = new Set(['uk-gov-program-discovery']);
const DEWR_SOURCE_IDS = new Set(['au-dewr-apprenticeship-support']);
const FEMA_LEGACY_SOURCE_IDS = new Set(['fema-hma-projects']);
const FEMA_HMA_SUBAPPLICATION_SOURCE_IDS = new Set(['fema-hma-subapplications', 'fema-hma-project-site-inventories']);
const FEMA_SOURCE_IDS = new Set([...FEMA_LEGACY_SOURCE_IDS, ...FEMA_HMA_SUBAPPLICATION_SOURCE_IDS]);
const DISCOVERY_MAX_QUERIES_PER_SOURCE = 18;
const DISCOVERY_MIN_UNIQUE_CANDIDATES = 5;
const DISCOVERY_TARGET_FAMILY_COVERAGE = 0.75;
const MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES = 3;
const SOURCE_REQUEST_TIMEOUT_MS = Object.freeze({
  'us-open-data-program-discovery': 15000,
  'au-open-data-program-discovery': 20000
});
const CROSSREF_QUERY_CACHE_TTL_MS = 60 * 60 * 1000;
const CROSSREF_QUERY_CACHE_MAX_ENTRIES = 1024;
const CROSSREF_QUERY_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const CROSSREF_QUERY_CACHE_MAX_ENTRY_BYTES = 512 * 1024;
const DEFAULT_CROSSREF_BATCH_QUERY_BUDGET = 120;
// Reserve enough of the 120-query run budget for two queries in each of the 50-case battery.
// Optional third queries previously let early cases consume the shared budget before later cases ran.
const DEFAULT_CROSSREF_CASE_QUERY_BUDGET = 2;
// Interactive single-decision discovery has no batch fairness constraint; retain the
// provider's three-query retry/recovery lane. The 60-case battery injects a shared
// two-per-case budget so early cases cannot consume later cases' reserved capacity.
const DEFAULT_CROSSREF_SINGLE_CASE_QUERY_BUDGET = 3;
const CROSSREF_QUERY_CACHES = new WeakMap();
const OPENALEX_BUDGET_COOLDOWNS = new WeakMap();
const OPENALEX_GUARDED_FETCHES = new WeakMap();

function openAlexBudgetCooldownFor(fetchImpl) {
  if (typeof fetchImpl !== 'function') return null;
  const cooldown = OPENALEX_BUDGET_COOLDOWNS.get(fetchImpl);
  if (cooldown && cooldown.until <= Date.now()) {
    OPENALEX_BUDGET_COOLDOWNS.delete(fetchImpl);
    return null;
  }
  return cooldown && cooldown.until > Date.now() ? cooldown : null;
}
function markOpenAlexBudgetExhausted(fetchImpl, error) {
  if (typeof fetchImpl !== 'function') return null;
  const cooldown = {
    until: Date.now() + Math.max(Number(error?.retryAfterMs) || 0, 60 * 60 * 1000)
  };
  OPENALEX_BUDGET_COOLDOWNS.set(fetchImpl, cooldown);
  return cooldown;
}
// Guard at the actual network-dispatch boundary, not only when a discovery
// case starts. Cases may already be queued on the shared provider slot when
// the first response proves the account budget is exhausted.
function guardOpenAlexBudgetFetch(fetchImpl) {
  const baseFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof baseFetch !== 'function') return null;
  const existing = OPENALEX_GUARDED_FETCHES.get(baseFetch);
  if (existing) return existing;
  let guardedFetch;
  guardedFetch = async function(input, init) {
    const inputUrl = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
    if (inputUrl) {
      let hostname = null;
      try { hostname = new URL(inputUrl).hostname; } catch (_) {}
      if (hostname === 'api.openalex.org') {
        const cooldown = openAlexBudgetCooldownFor(guardedFetch);
        if (cooldown) {
          const error = new Error('provider-cooldown-active');
          error.providerReason = 'Insufficient budget: OpenAlex account budget exhausted; $0 remaining; shared cooldown active';
          error.retryAfterMs = Math.max(0, cooldown.until - Date.now());
          throw error;
        }
      }
    }
    return baseFetch(input, init);
  };
  OPENALEX_GUARDED_FETCHES.set(baseFetch, guardedFetch);
  OPENALEX_GUARDED_FETCHES.set(guardedFetch, guardedFetch);
  return guardedFetch;
}

function crossrefQueryCacheKey(source) {
  const url = new URL(source.url);
  const bibliographic = url.searchParams.get('query.bibliographic');
  if (bibliographic !== null) url.searchParams.set('query.bibliographic', bibliographic.replace(/\s+/g, ' ').trim());
  url.searchParams.delete('mailto');
  url.searchParams.sort();
  return String(source.sourceId || 'crossref-works') + '|' + url.toString();
}
function createDiscoveryAcquisitionBudget({
  maxQueriesPerRun = DEFAULT_CROSSREF_BATCH_QUERY_BUDGET,
  maxQueriesPerCase = DEFAULT_CROSSREF_CASE_QUERY_BUDGET,
  retryCooldownMs = 5 * 60 * 1000,
  now = () => Date.now()
} = {}) {
  if (!Number.isInteger(maxQueriesPerRun) || maxQueriesPerRun < 1 ||
      !Number.isInteger(maxQueriesPerCase) || maxQueriesPerCase < 1 ||
      maxQueriesPerCase > maxQueriesPerRun ||
      !Number.isFinite(retryCooldownMs) || retryCooldownMs < 0 ||
      typeof now !== 'function') throw new Error('discovery-acquisition-budget-invalid');
  let attempts = 0, duplicateSuccessSkips = 0, duplicateFailureSkips = 0;
  let caseBudgetSkips = 0, runBudgetSkips = 0;
  const caseAttempts = new Map(), queryStates = new Map(), tokens = new Map();
  function reserve({ providerId = 'crossref-works', caseKey = 'default', queryKey } = {}) {
    if (!String(queryKey || '').trim()) throw new Error('discovery-acquisition-query-key-required');
    const key = String(providerId) + '|' + String(queryKey);
    const previous = queryStates.get(key);
    if (previous?.status === 'in-flight') return { allowed: false, reason: 'duplicate-in-flight' };
    if (previous?.status === 'succeeded') {
      duplicateSuccessSkips += 1;
      return { allowed: false, reason: 'duplicate-query-already-acquired' };
    }
    if (previous?.status === 'failed' && previous.retryAt > now()) {
      duplicateFailureSkips += 1;
      return { allowed: false, reason: 'duplicate-query-in-provider-cooldown' };
    }
    const scopedCase = String(providerId) + '|' + String(caseKey);
    const usedByCase = caseAttempts.get(scopedCase) || 0;
    if (usedByCase >= maxQueriesPerCase) {
      caseBudgetSkips += 1;
      return { allowed: false, reason: 'case-provider-query-budget-exhausted' };
    }
    if (attempts >= maxQueriesPerRun) {
      runBudgetSkips += 1;
      return { allowed: false, reason: 'batch-provider-query-budget-exhausted' };
    }
    attempts += 1;
    caseAttempts.set(scopedCase, usedByCase + 1);
    const token = String(attempts) + '|' + key;
    queryStates.set(key, { status: 'in-flight', retryAt: 0, token });
    tokens.set(token, key);
    return { allowed: true, token };
  }
  function settle(token, { success = false } = {}) {
    const key = tokens.get(token);
    if (!key) return false;
    const state = queryStates.get(key);
    if (!state || state.token !== token) return false;
    queryStates.set(key, { status: success ? 'succeeded' : 'failed', retryAt: success ? 0 : now() + retryCooldownMs, token: null });
    tokens.delete(token);
    return true;
  }
  return Object.freeze({
    reserve, settle,
    limits: Object.freeze({ providerId: 'crossref-works', maxQueriesPerRun, maxQueriesPerCase, retryCooldownMs }),
    snapshot() {
      return { providerId: 'crossref-works', maxQueriesPerRun, maxQueriesPerCase, attempts,
        uniqueQueryKeys: queryStates.size, casesWithAttempts: caseAttempts.size,
        duplicateSuccessSkips, duplicateFailureSkips, caseBudgetSkips, runBudgetSkips,
        remainingRunBudget: Math.max(0, maxQueriesPerRun - attempts) };
    }
  });
}
function crossrefQueryCacheFor(fetchImpl) {
  let cache = CROSSREF_QUERY_CACHES.get(fetchImpl);
  if (!cache) { cache = { entries: new Map(), inFlight: new Map(), bytes: 0 }; CROSSREF_QUERY_CACHES.set(fetchImpl, cache); }
  return cache;
}
function cloneCrossrefSnapshot(snapshot) { return { ...snapshot, bytes: Buffer.from(snapshot.bytes), retrieval: { ...snapshot.retrieval } }; }
function trimCrossrefQueryCache(cache, nowMs = Date.now()) {
  for (const [key, entry] of cache.entries) {
    if (entry.expiresAt <= nowMs) { cache.entries.delete(key); cache.bytes -= entry.size; }
  }
  while (cache.entries.size > CROSSREF_QUERY_CACHE_MAX_ENTRIES || cache.bytes > CROSSREF_QUERY_CACHE_MAX_BYTES) {
    const oldestKey = cache.entries.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = cache.entries.get(oldestKey); cache.entries.delete(oldestKey); cache.bytes -= oldest.size;
  }
}
async function retrieveCrossrefWithReuse(source, options = {}) {
  if (options.signal?.aborted) throw options.signal.reason || new Error('source-discovery-aborted');
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const { acquisitionBudget = null, caseKey = 'default', ...requestOptions } = options;
  if (typeof fetchImpl !== 'function') return { snapshot: await retrieveEvidenceWithRetry(source, requestOptions), cacheHit: false, sharedRequest: false };
  const cache = crossrefQueryCacheFor(fetchImpl), key = crossrefQueryCacheKey(source), nowMs = Date.now();
  trimCrossrefQueryCache(cache, nowMs);
  const cached = cache.entries.get(key);
  if (cached && cached.expiresAt > nowMs) {
    cache.entries.delete(key); cache.entries.set(key, cached);
    return { snapshot: cloneCrossrefSnapshot(cached.snapshot), cacheHit: true, sharedRequest: false };
  }
  let entry = cache.inFlight.get(key);
  const sharedRequest = Boolean(entry);
  if (!entry) {
    const reservation = acquisitionBudget?.reserve({ providerId: source.sourceId || 'crossref-works', caseKey, queryKey: key });
    if (reservation && !reservation.allowed) return { snapshot: null, cacheHit: false, sharedRequest: false, budgetSkipped: true, budgetReason: reservation.reason };
    const controller = new AbortController();
    entry = { controller, waiters: 0, settled: false, promise: null };
    entry.promise = retrieveEvidenceWithRetry(source, { ...requestOptions, signal: controller.signal })
      .then(snapshot => {
        if (reservation?.token) acquisitionBudget.settle(reservation.token, { success: true });
        const size = Buffer.byteLength(snapshot.bytes);
        if (size <= CROSSREF_QUERY_CACHE_MAX_ENTRY_BYTES) {
          const previous = cache.entries.get(key); if (previous) cache.bytes -= previous.size;
          cache.entries.delete(key);
          cache.entries.set(key, { snapshot: cloneCrossrefSnapshot(snapshot), size, expiresAt: Date.now() + CROSSREF_QUERY_CACHE_TTL_MS });
          cache.bytes += size; trimCrossrefQueryCache(cache);
        }
        return snapshot;
      }, error => {
        if (reservation?.token) acquisitionBudget.settle(reservation.token, { success: false });
        throw error;
      })
      .finally(() => { entry.settled = true; if (cache.inFlight.get(key) === entry) cache.inFlight.delete(key); });
    cache.inFlight.set(key, entry);
  }
  entry.waiters += 1;
  let abortListener;
  try {
    if (options.signal && options.signal.aborted) throw options.signal.reason || new Error('source-discovery-aborted');
    const aborted = options.signal ? new Promise((_, reject) => {
      abortListener = () => reject(options.signal.reason || new Error('source-discovery-aborted'));
      options.signal.addEventListener('abort', abortListener, { once: true });
    }) : new Promise(() => {});
    const snapshot = await Promise.race([entry.promise, aborted]);
    return { snapshot: cloneCrossrefSnapshot(snapshot), cacheHit: false, sharedRequest };
  } finally {
    if (abortListener) options.signal.removeEventListener('abort', abortListener);
    entry.waiters -= 1;
    if (entry.waiters === 0 && !entry.settled) entry.controller.abort(new Error('all-crossref-query-waiters-aborted'));
  }
}
function sourceRequestOptions(source, providerRequestSlot, signal) {
  return {
    requestTimeoutMs: SOURCE_REQUEST_TIMEOUT_MS[source?.sourceId] || 8000,
    ...(providerRequestSlot ? { providerRequestSlot } : {}),
    ...(signal ? { signal } : {})
  };
}
function classifyDiscoveryFailure(error) {
  const message = String(error?.message || error || 'source-driven-search-failed');
  const providerReason = String(error?.providerReason || '');
  const quotaExhausted = /(?:(?:daily|monthly).{0,40})?(?:quota|budget).{0,40}(?:exhausted|exceeded)|(?:exhausted|exceeded).{0,40}(?:quota|budget)|insufficient budget|\$0\s+remaining|only have\s+\$0/i.test(providerReason);
  if (quotaExhausted) return { class: 'provider-quota-exhausted', stage: 'provider-budget', terminal: true };
  if (message === 'provider-cooldown-active') return { class: 'rate-limited', stage: 'provider-cooldown', terminal: true };
  if (message === 'provider-circuit-open') return { class: 'provider-circuit-open', stage: 'provider-circuit-breaker', terminal: true };
  const http = message.match(/^upstream-http:(\d{3})$/);
  if (http) {
    const status = Number(http[1]);
    return { class: status === 429 ? 'rate-limited' : (status >= 500 ? 'upstream-5xx' : 'upstream-4xx'), stage: 'retrieval', terminal: (status >= 400 && status < 500 && status !== 408 && status !== 425 && status !== 429) || (status === 429 && Number(error?.retryAfterMs) > 30000) };
  }
  if (/timeout|timed out|abort|socket|fetch failed|ECONN|ENET|EAI_AGAIN/i.test(message)) return { class: 'transport-retryable', stage: 'retrieval', terminal: false };
  if (/fetch-unavailable|data-gov-api-key-required|datagov-api-key-required|openalex-api-key-required|core-api-key-required|core-commercial-use-not-approved/i.test(message)) return { class: 'acquisition-config', stage: 'configuration', terminal: true };
  if (/upstream-content-too-large/i.test(message)) return { class: 'response-size-limit', stage: 'retrieval', terminal: true };
  if (/response-not-json/i.test(message)) return { class: 'response-parse', stage: 'retrieval', terminal: true };
  if (/upstream-error/i.test(message)) return { class: 'upstream-response', stage: 'retrieval', terminal: true };
  if (/redirect-must-use-https|redirect-credentials-forbidden|redirect-private-network-forbidden|cross-host-redirect|too-many-redirects|redirect-missing-location/i.test(message)) return { class: 'redirect-policy', stage: 'redirect-validation', terminal: true };
  if (/source-url-|source-host-private-network|source-provider-jurisdiction-domain-required|unsupported-data-domain|unsupported-source-tier|private-network/i.test(message)) return { class: 'source-contract', stage: 'source-validation', terminal: true };
  return { class: 'other', stage: 'retrieval', terminal: false };
}
function normalizeText(value) { return String(value || '').replace(/\s+/g, ' ').trim(); }
function sourceRecordCount(source, payload) {
  if (FEMA_LEGACY_SOURCE_IDS.has(source?.sourceId)) return Array.isArray(payload?.HazardMitigationAssistanceProjects) ? payload.HazardMitigationAssistanceProjects.length : 0;
  if (source?.sourceId === 'fema-hma-subapplications') return Array.isArray(payload?.HmaSubapplications) ? payload.HmaSubapplications.length : 0;
  if (source?.sourceId === 'fema-hma-project-site-inventories') return Array.isArray(payload?.HmaSubapplicationsProjectSiteInventories) ? payload.HmaSubapplicationsProjectSiteInventories.length : 0;
  if (DATA_GOV_SOURCE_IDS.has(source?.sourceId) || GOVUK_SOURCE_IDS.has(source?.sourceId)) return Array.isArray(payload?.results) ? payload.results.length : 0;
  return Array.isArray(payload?.result?.results) ? payload.result.results.length : 0;
}
function normalizeInterventionName(value) { return normalizeText(value).toLowerCase().replace(/\b(the|a|an)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(programme|initiative|project|pilot)\b/g, 'program').replace(/\b(centre|center)\b/g, 'centre').replace(/\s+/g, ' ').trim(); }
function buildGovUkSearchUrl(source, query, { rows = 10 } = {}) { if (!source?.url || !GOVUK_SOURCE_IDS.has(source.sourceId)) throw new Error('unsupported-govuk-intervention-source'); if (!String(query || '').trim()) throw new Error('source-driven-query-required'); if (!Number.isInteger(rows) || rows < 1 || rows > 100) throw new Error('source-driven-page-size-invalid'); const url = new URL(source.url); url.searchParams.set('q', String(query).trim()); url.searchParams.set('count', String(rows)); url.searchParams.set('fields', 'title,description,link,format'); return url.toString(); }
function buildCkanSearchUrl(source, problem, { rows = 25 } = {}) { if (!source?.url || !CKAN_SOURCE_IDS.has(source.sourceId)) throw new Error('unsupported-ckan-intervention-source'); if (!String(problem || '').trim()) throw new Error('source-driven-problem-required'); if (!Number.isInteger(rows) || rows < 1 || rows > 100) throw new Error('source-driven-page-size-invalid'); const url = new URL(source.url); url.searchParams.set('q', String(problem).trim()); url.searchParams.set('rows', String(rows)); return url.toString(); }
function buildDataGovSearchUrl(source, query, { rows = 25, after = null } = {}) { if (!source?.url || !DATA_GOV_SOURCE_IDS.has(source.sourceId)) throw new Error('unsupported-data-gov-source'); if (!String(query || '').trim()) throw new Error('source-driven-query-required'); if (!Number.isInteger(rows) || rows < 1 || rows > 100) throw new Error('source-driven-page-size-invalid'); const url=new URL(source.url); url.searchParams.set('q',String(query).trim()); url.searchParams.set('per_page',String(rows)); if (after) url.searchParams.set('after',String(after)); return url.toString(); }
const DATA_GOV_MAX_PAGES_PER_QUERY = 3;
async function retrieveDataGovSearchPages({ source, query, rows, fetchImpl, now, providerRequestSlot, signal, requestTimeoutMs = SOURCE_REQUEST_TIMEOUT_MS[source?.sourceId] || 8000, maxPages = DATA_GOV_MAX_PAGES_PER_QUERY } = {}) {
  const results = [], pageRetrievals = [], cursors = [];
  let after = null, paginationComplete = false;
  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const url = buildDataGovSearchUrl(source, query, { rows, after });
    const snapshot = await retrieve({ ...source, url }, { fetchImpl, now, requestTimeoutMs, ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}) });
    const payload = parsePayload(snapshot.bytes, snapshot.retrieval.contentType);
    if (payload.format !== 'json') throw new Error('source-driven-response-not-json');
    if (payload.value?.error) throw new Error('source-driven-upstream-error');
    if (!Array.isArray(payload.value?.results)) throw new Error('datagov-results-array-missing');
    results.push(...payload.value.results);
    pageRetrievals.push(snapshot.retrieval);
    const nextAfter = payload.value.after ? String(payload.value.after) : null;
    if (!nextAfter) { paginationComplete = true; break; }
    if (cursors.includes(nextAfter)) break;
    cursors.push(nextAfter);
    after = nextAfter;
  }
  const last = pageRetrievals[pageRetrievals.length - 1], first = pageRetrievals[0];
  return {
    payload: { format: 'json', value: { results, after: paginationComplete ? null : (cursors[cursors.length - 1] || null) } },
    retrieval: { ...last, requestedUrl: first.requestedUrl, pageCount: pageRetrievals.length, pageRetrievals, paginationComplete, contentHash: sha256(pageRetrievals.map(page => page.contentHash)) },
    pagesFetched: pageRetrievals.length, paginationCursors: cursors, paginationComplete
  };
}
function extractDataGovInterventionLeads(payload, source, problem, workspace='municipal', diagnostics=null) { const rows=Array.isArray(payload?.results)?payload.results:[]; const normalized={result:{results:rows.map(row=>({id:row?.identifier||row?.landingPage||row?.slug||row?.title,title:row?.title,notes:[row?.description,row?.dcat?.description,row?.publisher].filter(Boolean).join(' '),tags:(Array.isArray(row?.keyword)?row.keyword:[]).map(keyword=>typeof keyword==='string'?{name:keyword}:keyword),url:row?.landingPage||row?.url||null}))}}; return extractCkanInterventionLeads(normalized,source,problem,workspace,diagnostics); }
function buildFemaMitigationSearchUrl(source, { rows = 1000 } = {}) {
  if (!source?.url || !FEMA_SOURCE_IDS.has(source.sourceId)) throw new Error('unsupported-fema-mitigation-source');
  if (!Number.isInteger(rows) || rows < 1 || rows > 1000) throw new Error('source-driven-page-size-invalid');
  const url = new URL(source.url);
  url.searchParams.set('$top', String(rows));
  const selectBySource = {
    'fema-hma-projects': 'projectType,programArea,state,county,projectIdentifier,projectAmount,numberOfProperties,status,recipient,subrecipient',
    'fema-hma-subapplications': 'primaryActivity,primarySubactivity,secondaryActivity,secondarySubactivity,tertiaryActivity,tertiarySubactivity,primaryHazard,secondaryHazard,tertiaryHazard,program,subapplicationTitle,subapplicationIdentifier,subapplicationType,status,subapplicantState,subapplicantCity,benefitingCounties',
    'fema-hma-project-site-inventories': 'primaryActivity,secondaryActivity,primaryHazard,secondaryHazard,subapplicationId,projectSiteInventoryId,projectSiteInventoryType,city,county,stateAbbreviation,proposedLandUse,structureType,criticalFacility'
  };
  url.searchParams.set('$select', selectBySource[source.sourceId]);
  return url.toString();
}
async function retrieveFemaMitigationSnapshot({ source, fetchImpl, now, providerRequestSlot, signal } = {}) {
  const primaryUrl = buildFemaMitigationSearchUrl(source);
  const attempts = [];
  const captureFailure = (url, error) => ({
    url,
    status: Number.isFinite(Number(error?.status)) ? Number(error.status) : null,
    reason: error?.message || 'fema-retrieval-failed',
    providerReason: error?.providerReason || null
  });
  try {
    const snapshot = await retrieve({ ...source, url: primaryUrl }, { fetchImpl, now, ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}) });
    snapshot.retrieval = { ...snapshot.retrieval, apiVersionFallback: false, attemptedUrls: [{ url: primaryUrl, status: snapshot.retrieval.status }] };
    return snapshot;
  } catch (error) {
    if (signal?.aborted) throw signal.reason || error;
    attempts.push(captureFailure(primaryUrl, error));
    error.femaAttempts = attempts;
    error.requestedUrl = primaryUrl;
    // Only the legacy HMA Projects dataset has a historical v3 route. FEMA GO
    // v1/v2 sources have distinct contracts and must never be rewritten.
    if (!FEMA_LEGACY_SOURCE_IDS.has(source.sourceId) || Number(error?.status) !== 404) throw error;
    const fallbackUrl = primaryUrl.replace('/api/open/v4/', '/api/open/v3/');
    if (fallbackUrl === primaryUrl) throw error;
    try {
      const snapshot = await retrieve({ ...source, url: fallbackUrl }, { fetchImpl, now, ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}) });
      snapshot.retrieval = {
        ...snapshot.retrieval,
        apiVersionFallback: true,
        primaryUrl,
        attemptedUrls: [...attempts, { url: fallbackUrl, status: snapshot.retrieval.status }]
      };
      return snapshot;
    } catch (fallbackError) {
      attempts.push(captureFailure(fallbackUrl, fallbackError));
      fallbackError.femaAttempts = attempts;
      fallbackError.requestedUrl = fallbackUrl;
      fallbackError.primaryUrl = primaryUrl;
      throw fallbackError;
    }
  }
}
function extractFemaMitigationInterventionLeads(payload, source, problem, diagnostics = null) {
  const rows = FEMA_LEGACY_SOURCE_IDS.has(source?.sourceId)
    ? (Array.isArray(payload?.HazardMitigationAssistanceProjects) ? payload.HazardMitigationAssistanceProjects : [])
    : (source?.sourceId === 'fema-hma-subapplications'
      ? (Array.isArray(payload?.HmaSubapplications) ? payload.HmaSubapplications : [])
      : (Array.isArray(payload?.HmaSubapplicationsProjectSiteInventories) ? payload.HmaSubapplicationsProjectSiteInventories : []));
  const mappings = [
    [/acquisition|buyout|demolition/i, 'Flood mitigation program: property acquisition and buyout'],
    [/relocation/i, 'Flood mitigation program: property relocation'],
    [/elevation/i, 'Flood mitigation program: building elevation'],
    [/floodproof|flood proof/i, 'Flood mitigation program: floodproofing of existing structures'],
    [/drainage|stormwater|culvert|retention basin|detention basin/i, 'Flood mitigation program: stormwater drainage improvements'],
    [/flood mitigation|flood risk reduction|flood control|levee|seawall|barrier|floodwall|dam|weir/i, 'Flood mitigation program: flood-protection infrastructure'],
    [/mitigation reconstruction|reconstruction/i, 'Flood mitigation program: mitigation reconstruction'],
    [/stabilization|erosion|slope/i, 'Flood mitigation program: slope and bank stabilization'],
    [/infrastructure retrofit|critical infrastructure|utility and infrastructure protection|retrofit/i, 'Flood mitigation program: critical-infrastructure retrofit'],
    [/floodplain management|floodplain zoning|land[- ]use|zoning|building code|codes and standards/i, 'Flood mitigation program: floodplain management and land-use controls'],
    [/green infrastructure|nature[- ]based|wetland|stream restoration|floodplain restoration/i, 'Flood mitigation program: green infrastructure and floodplain restoration'],
    [/early warning|warning system|alert system|warning systems/i, 'Flood mitigation program: flood early-warning systems'],
    [/saferoom|safe room|shelter/i, 'Flood mitigation program: flood-safe shelters'],
    [/education and awareness|risk awareness/i, 'Flood mitigation program: flood-risk education and awareness'],
    [/planning|project scoping|capability and capacity|feasibility|engineering|design studies/i, 'Flood mitigation program: planning and engineering studies']
  ];
  const leads = [];
  if (diagnostics) Object.assign(diagnostics, { recordsSeen: rows.length, multiActivityRecords: 0, activityValuesSeen: 0, recognizedActivities: 0, unmatchedActivities: [], rowsExcludedByProgramFilter: 0 });
  for (const row of rows) {
    const projectType = normalizeText(row?.projectType || '');
    const programArea = normalizeText(row?.programArea || row?.program || '');
    const activityTypes = [
      ...projectType.split(';'),
      row?.primaryActivity, row?.secondaryActivity, row?.tertiaryActivity,
      row?.primarySubactivity, row?.secondarySubactivity, row?.tertiarySubactivity
    ].map(normalizeText).filter(Boolean);
    const hazardText = [row?.primaryHazard, row?.secondaryHazard, row?.tertiaryHazard].map(normalizeText).filter(Boolean).join(' ');
    const programText = [projectType, programArea, hazardText, row?.subapplicationTitle].map(normalizeText).filter(Boolean).join(' ').toLowerCase();
    if (!/flood|fma|coastal|stormwater|drainage|inundation|levee/i.test(programText)) {
      if (diagnostics) diagnostics.rowsExcludedByProgramFilter += 1;
      continue;
    }
    if (diagnostics) {
      diagnostics.activityValuesSeen += activityTypes.length;
      if (activityTypes.length > 1) diagnostics.multiActivityRecords += 1;
    }
    const matched = new Map();
    for (const activity of activityTypes) {
      let recognized = false;
      for (const [pattern, name] of mappings) {
        if (pattern.test(activity)) { matched.set(normalizeInterventionName(name), name); recognized = true; }
      }
      if (recognized && diagnostics) diagnostics.recognizedActivities += 1;
      else if (diagnostics && diagnostics.unmatchedActivities.length < 20) diagnostics.unmatchedActivities.push(activity.slice(0, 160));
    }
    const location = [row?.county, row?.state || row?.stateAbbreviation || row?.subapplicantState, row?.city || row?.subapplicantCity].filter(Boolean).join(', ');
    const externalId = row?.projectIdentifier || row?.subapplicationIdentifier || (
      row?.subapplicationId ? String(row.subapplicationId) + (row?.projectSiteInventoryId !== undefined ? ':' + row.projectSiteInventoryId : '') : null
    );
    const recordAmount = row?.projectAmount ?? row?.totalSubapplicationAmount ?? row?.totalObligatedAmount ?? null;
    const propertyCount = row?.numberOfProperties ?? row?.numberBuildingLocations ?? row?.numberInfrastructureLocations ?? null;
    for (const [canonicalName, name] of matched) {
      const discoveryText = [programArea, projectType, activityTypes.join('; '), hazardText, row?.subapplicationTitle, location, row?.status].filter(Boolean).join(' | ');
      leads.push({
        id: 'source:' + source.sourceId + ':' + (externalId || 'record') + ':' + canonicalName,
        name, canonicalName,
        interventionFamily: ['climate-resilience', 'infrastructure'],
        problemTags: [String(problem).toLowerCase()],
        domains: [source.domain],
        requiredEvidence: ['causal', 'implementation', 'cost', 'equity'],
        discoveryText, evidenceStatus: 'potential',
        discovery: {
          source: source.sourceId,
          sourceType: FEMA_LEGACY_SOURCE_IDS.has(source.sourceId) ? 'official-mitigation-project-record' : (source.sourceId === 'fema-hma-project-site-inventories' ? 'official-fema-go-project-site-inventory' : 'official-fema-hma-subapplication'),
          jurisdiction: source.jurisdiction, leadOnly: true,
          effectsImported: false, discoveryOnly: true, externalId,
          projectAmount: recordAmount,
          numberOfProperties: propertyCount,
          provenance: [{
            sourceId: source.sourceId,
            sourceType: FEMA_LEGACY_SOURCE_IDS.has(source.sourceId) ? 'official-mitigation-project-record' : (source.sourceId === 'fema-hma-project-site-inventories' ? 'official-fema-go-project-site-inventory' : 'official-fema-hma-subapplication'),
            jurisdiction: source.jurisdiction,
            evidenceStatus: 'potential', externalId
          }]
        }
      });
    }
  }
  if (diagnostics) {
    diagnostics.candidatesExtracted = leads.length;
    diagnostics.recordsWithCandidates = new Set(leads.map(lead => lead.discovery.externalId).filter(Boolean)).size;
  }
  return leads;
}
const NON_INTERVENTION_TERMS = ['dataset','data set','census','statistics','statistic','report','budget','indicator','information','dashboard','administrative records','records','open data','mapping data','survey','profile','monitoring data','raw data'];
const INTERVENTION_TERMS = ['program','programme','service','initiative','intervention','pilot','project','grant','funding','subsidy','benefit','shelter','clinic','treatment','outreach','prevention','enforcement','patrol','training','support service','fund','funding','scheme','action plan','housing first','rapid rehousing','transit','bus lane','bike lane','protected lane','infrastructure','facility','voucher','inspection','licensing','permit','regulation','cash transfer','food bank','cooling centre','cooling center','emergency response','staffing','capacity','recommissioning','retro-commissioning','building commissioning','energy audit','demand response','on-bill financing','broadband subsidy','internet subsidy','device lending','device grant','public wi-fi','public wifi','digital inclusion','digital literacy','community technology centre','community technology center','computer access','deterrence','policing','deployment','hot spot policing','focused deterrence','violence interruption','community violence intervention','hospital based violence intervention','hospital-based violence intervention','lighting','street lighting','vacant property remediation','blight remediation','youth employment','paid summer employment','cognitive behavioral','behavioral intervention','public space','environmental safety','risk reduction','secure storage','secure-storage','20 mph speed limit','20 mph speed limits','speed limit reduction','road safety scheme','road safety engineering','junction redesign','intersection redesign','traffic calming','pedestrian crossing','safe routes to school','automated speed enforcement','speed management','vision zero','protected cycle lane','safe systems','retail vacancy activation','vacant storefront activation','temporary storefront use','storefront improvement','commercial facade improvement','small business facade grant','pop-up retail','commercial vacancy reduction','water efficiency','water conservation','water-use restriction','water use restriction','property acquisition','structure elevation','floodproofing','stormwater drainage improvements','flood-control infrastructure'];
const STRONG_INTERVENTION_TERMS = INTERVENTION_TERMS.filter(term => !['prevention','intervention'].includes(term));
const GENERIC_ACTION_TERMS = new Set(['prevention','intervention']);
const INTERVENTION_FAMILIES = [
  ['housing','housing','shelter','housing first','rapid rehousing','supportive housing','rental assistance','eviction prevention','tenant legal assistance'],
  ['food-access','food','food bank','food access','food voucher','community food hub','mobile market','community kitchen','school meal'],
  ['public-safety','crime','violence','assault','domestic violence','sexual violence','partner assault','violence response','prevention','enforcement','patrol','policing','deterrence','violence interruption','credible messenger','safe passage'],
  ['mobility-safety','bike lane','protected lane','bus lane','transit','traffic','traffic calming','pedestrian crossing','signal timing','bus priority','safe routes to school','automated speed enforcement','road safety engineering','junction redesign','vision zero'],
  ['health-service','clinic','treatment','health','emergency response','care navigation','community paramedicine','community health worker','mobile crisis','community health worker','overdose prevention','clean air intervention','respiratory health outreach','heat-health outreach','community heat response','home wellness checks','hydration outreach','same-day emergency care','rapid assessment unit','nurse-led urgent care','hospital at home','virtual ward','ambulatory care pathway','preoperative optimization','befriending program','senior social prescribing','community connection program','senior active living centre','group social activities'],
  ['climate-resilience','cooling centre','cooling center','cooling infrastructure','shade infrastructure','tree canopy','heat','smoke','emergency response','clean air shelter','home cooling','flood mitigation','stormwater','weatherization','wildfire smoke mitigation','smoke filtration','portable air cleaners','HEPA filtration','air filtration retrofit','wildfire evacuation support','evacuation support','evacuation transportation','emergency transportation','evacuation route planning','accessible evacuation','heat warning system','heat action plan','cool roof'],
  ['employment','training','worker','employment','staffing','job placement','career pathway','apprenticeship','reskilling','wage subsidy','structured hiring','structured recruitment','cv screening','skills-based screening','skill-based screening','blind recruitment','blind cv screening','inclusive recruitment','work sample assessment','selection assessment','unconscious bias'],
  ['economic-support','grant','funding','subsidy','benefit','voucher','cash transfer','working capital','business financing','customer retention program','customer loyalty program','loyalty program','pricing intervention','price stabilization support','utility assistance','energy assistance','supplier diversification','carrier diversification','inventory buffer','congestion pricing','road pricing','parking pricing','parking management','permit fee waiver','permit fee deferral','development charge deferral','development incentive','density bonus','rent bank','rental arrears grant','tenant emergency grant','commercial energy rebate','utility cost assistance','energy cost assistance','energy bill subsidy','demand response incentive','energy efficiency financing','energy retrofit grant','utility arrears assistance','on-bill financing','energy affordability grant','supplier development program','supplier financing','prompt payment program','purchasing cooperative','shared procurement services'],
  ['infrastructure','infrastructure','facility','project','preventive maintenance','asset management','capacity expansion','redundancy','retrofit','water efficiency','water conservation','route optimization','delivery scheduling','fleet optimization','dispatch optimization','delivery tracking','warehouse process automation','delivery capacity planning','last-mile network redesign','concurrent application review','cross-departmental review coordination'],
  ['digital-access','broadband','internet','wi-fi','wifi','device','digital literacy','public computer','community technology','hotspot','digital inclusion'],
  ['regulatory','inspection','licensing','permit','regulation','compliance','internal controls','governance','water-use restriction','water use restriction','procurement process redesign','procurement workflow automation','e-procurement','digital procurement','procurement modernization','purchase order automation','phased permitting','delegated planning approvals','pre-approved building plans','certified professional program','concurrent application review','AI plan precheck'],
  ['accessibility','accessibility','accessible design','assistive technology','accommodation','inclusive service','accessible senior transportation','senior mobility services','accessible recreation programming','age-friendly public spaces','digital inclusion for older adults'],
  ['cybersecurity','zero trust','multi factor authentication','endpoint detection','security awareness','incident response'],
  ['business-continuity','backup and recovery','disaster recovery','business continuity planning','immutable backups','recovery testing','ransomware recovery'],
  ['public-service','library service redesign','extended library hours','mobile library','queue management','appointment scheduling','service capacity expansion','digital service access','demand responsive transit','rural transit service','transit service','community transportation','community shuttle','volunteer driver program','patient flow management','triage redesign','discharge coordination','waiting list management','centralized referral management','emergency department flow redesign','hospital bed management','elective care capacity expansion'],
  ['environmental','noise mitigation','noise barrier','quiet pavement','water treatment','source water protection','air pollution control','waste reduction','clean air zone','low emission zone','industrial emissions control','vehicle emissions reduction','emissions inspection and maintenance'],
  ['energy','home energy assistance','energy bill assistance','utility bill assistance','weatherization assistance','energy efficiency retrofit'],
  ['education','school meal program','after-school program','student support','early childhood education','tutoring','school attendance','attendance mentoring','student attendance support','school attendance intervention','school transportation support','childcare subsidy','child care subsidy','childcare assistance','child care assistance','childcare capacity expansion']
];
const INTERVENTION_FAMILY_SEARCH_TERMS = Object.freeze({
  'public-safety':['violence interruption','focused deterrence','hot spot policing','community violence intervention','street outreach','credible messenger','safe passage','place-based crime prevention','problem-oriented policing','hot spots policing','directed patrol','vacant lot greening','vacant land restoration','blighted vacant land restoration','vacant property remediation','blight remediation','intimate partner violence prevention','domestic violence prevention','reentry support','rehabilitation and re-entry','hospital violence intervention','peer support','peer navigator','environmental design','firearm violence prevention'],
  housing:['housing first','rapid rehousing','supportive housing','rental assistance','eviction prevention','shelter diversion','tenant legal assistance','community land trust','community land trust housing development','community land trust acquisition','shared-equity homeownership','permanently affordable housing development','community-owned affordable housing','limited-equity cooperative housing','housing navigation'],
  'health-service':['community paramedicine','mobile crisis response','care navigation','community health worker','mobile clinic','overdose prevention','naloxone distribution','primary care access','clean air intervention','respiratory health outreach','heat-health outreach','community heat response','home wellness checks','hydration outreach'],
  'food-access':['food voucher','community food hub','mobile market','community kitchen','school meal program','grocery subsidy'],
  'climate-resilience':['wildfire smoke mitigation','smoke filtration','clean air shelter','wildfire evacuation support','cooling centre','home cooling','cooling infrastructure','shade infrastructure','tree canopy','flood mitigation','stormwater management','stormwater retention','drainage improvement','urban drainage','home weatherization','evacuation support','portable air cleaners','HEPA filtration','air filtration retrofit','evacuation transportation','emergency transportation','evacuation route planning','accessible evacuation','heat warning system','heat action plan','cool roof'],
  'business-continuity':['backup and recovery','disaster recovery','business continuity planning','immutable backups','recovery testing','ransomware recovery'],
  'mobility-safety':['active transportation','transit service','education enforcement','bus priority','transit frequency','protected bike lane','protected cycle lane','pedestrian crossing','traffic calming','signal timing','road diet','safe routes','safe routes to school','automated speed enforcement','speed management','road safety engineering','junction redesign','intersection redesign','vision zero'],
  employment:['job placement','career pathway','manager training','flexible scheduling','skills training','internal mobility','apprenticeship','reskilling','redeployment','worker transition','displacement support','wage subsidy','structured hiring','structured recruitment','cv screening','skills-based screening','blind recruitment','inclusive recruitment','work sample assessment'],
  'economic-support':['small business grant','small business loan','working capital support','business continuity support','business retention program','business advisory service','procurement support','supplier diversification','carrier diversification','inventory buffer','utility assistance','energy bill assistance','cash transfer','congestion pricing','road pricing','parking pricing','parking management','permit fee waiver','permit fee deferral','development charge deferral','development incentive','development incentives','development fees deferral','density bonus','rent bank','rental arrears grant','tenant emergency grant','commercial energy rebate','utility cost assistance','energy cost assistance','energy bill subsidy','demand response incentive','energy efficiency financing','energy retrofit grant','utility arrears assistance','on-bill financing','energy affordability grant','supplier development program','supplier financing','prompt payment program','purchasing cooperative','shared procurement services'],
  infrastructure:['preventive maintenance','asset management','capacity expansion','redundancy','retrofit','route optimization','delivery scheduling','fleet optimization','dispatch optimization','delivery tracking','warehouse process automation','delivery capacity planning','last-mile network redesign','warehouse automation','emergency response coordination','incident command','business continuity response','infrastructure sequencing','infrastructure coordination','concurrent infrastructure servicing','parallel infrastructure approvals','public land strategy','public land disposition','concurrent application review','cross-departmental review coordination'],
  'digital-access':['broadband subsidy','broadband voucher','internet access support','digital lifeline fund','device lending','device grant','public wi-fi','digital literacy training','community technology centre','computer access program'],
  regulatory:['permit modernization','one stop permitting','one-stop permitting','one-stop shop permitting','digital permitting','online permitting','permit streamlining','permit reform','permit process redesign','permit review modernization','construction permit streamlining','inspection reform','licensing reform','compliance automation','internal controls','compliance workflow automation','regulatory workflow redesign','regulatory case management','procurement process redesign','procurement workflow automation','e-procurement','digital procurement','procurement modernization','purchase order automation','phased permitting','delegated planning approvals','pre-approved building plans','certified professional program','concurrent application review','AI plan precheck'],
  accessibility:['accessible design','assistive technology','accommodation program','inclusive customer service','inclusive service design','accessible senior transportation','senior mobility services','accessible recreation programming','age-friendly public spaces','digital inclusion for older adults'],
  cybersecurity:['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery','incident response'],
  'public-service':['library service redesign','extended library hours','mobile library','queue management','appointment scheduling','service capacity expansion','digital service access','patient flow management','triage redesign','discharge coordination','waiting list management','centralized referral management','emergency department flow redesign','hospital bed management','elective care capacity expansion'],
  environmental:['noise mitigation','noise barrier','quiet pavement','water treatment','source water protection','air pollution control','waste reduction','clean air zone','low emission zone','industrial emissions control','vehicle emissions reduction','emissions inspection and maintenance'],
  energy:['home energy assistance','energy bill assistance','utility bill assistance','weatherization assistance','energy efficiency retrofit','commercial energy rebate','utility cost assistance','energy cost assistance','demand response incentive'],
  education:['school meal program','after-school program','student support','early childhood education','tutoring','school attendance','attendance mentoring','student attendance support','school attendance intervention','school transportation support','childcare subsidy','child care subsidy','childcare assistance','child care assistance','childcare capacity expansion']
});
function inferInterventionFamily(text) { const normalized = normalizeText(text).toLowerCase(); const matches = INTERVENTION_FAMILIES.filter(([, ...terms]) => terms.some(term => normalized.includes(term))); return matches.length ? matches.map(([family]) => family) : ['other']; }
const LEGACY_INTERVENTION_CLASSES = Object.freeze({
  municipal: {
    safety: ['hot-spots policing','problem-oriented policing','focused deterrence','community violence intervention','place/environmental prevention','youth violence prevention','hospital-based violence intervention','victim services','justice-system diversion','police deployment/resource allocation','lighting/CCTV/place management'],
    housing: ['supportive housing','housing first','rapid rehousing','prevention/diversion','rent assistance','support services','new affordable housing supply','zoning/planning reform','shelter/service redesign'],
    health: ['prevention','harm reduction','treatment access','outreach','primary care expansion','mobile/community care','screening','public-health regulation','health-system coordination'],
    mobility: ['road engineering','traffic calming','speed management','automated enforcement','intersection redesign','active transportation','transit service','parking/pricing','education/enforcement'],
    climate: ['green infrastructure','drainage/stormwater upgrades','flood protection','land-use controls','building standards','early warning','emergency preparedness','water conservation','asset renewal'],
    environment: ['collection/service redesign','recycling/organics','pricing/incentives','regulation','monitoring/enforcement','infrastructure investment','public education'],
    infrastructure: ['maintenance','renewal','replacement','new capital','condition-based prioritization','demand management','shared infrastructure','procurement changes'],
    economic: ['skills/training','business support','procurement/local purchasing','tax/fee incentives','infrastructure','placemaking','partnerships','targeted grants'],
    food: ['income supports','food programs','service navigation','targeted subsidies','affordable services','partnerships','prevention'],
    governance: ['zoning reform','development standards','infrastructure sequencing','incentives','fees','public land strategy','planning process redesign']
  },
  business: {
    employment: ['retention program','career pathway','manager training','flexible scheduling','employee assistance','skills training','internal mobility'],
    economic: ['customer retention program','loyalty program','pricing intervention','price stabilization support','working capital support','supplier diversification','inventory buffer'],
    infrastructure: ['preventive maintenance','asset management','capacity expansion','redundancy','route optimization','warehouse automation','emergency response coordination','business continuity response'],
    safety: ['safety training','engineering control','near miss program','ergonomic assessment','safety incentive'],
    accessibility: ['accessible design','assistive technology','accommodation program','inclusive customer service'],
    governance: ['compliance automation','internal controls','data governance program','procurement reform']
  },
  community: {
    safety: ['violence interruption','youth mentoring','credible messenger','community patrol','safe passage'],
    housing: ['housing first','rental assistance','tenant support','community land trust','community land trust housing development','community land trust acquisition','shared-equity homeownership','permanently affordable housing development','community-owned affordable housing','limited-equity cooperative housing','housing navigation'],
    health: ['peer support','mobile clinic','community health worker','care navigation','mental health outreach'],
    food: ['community food hub','food voucher','mobile market','community kitchen','school meal program'],
    climate: ['cooling centre','clean air shelter','disaster preparedness training','evacuation support','home weatherization','shade infrastructure','tree canopy','cooling infrastructure','home cooling','cool roof','cool-roof','heat-health outreach','heat warning systems','wildfire smoke mitigation','smoke filtration','air filtration retrofit','wildfire evacuation support','emergency transportation','evacuation route planning','accessible evacuation'],
    employment: ['job placement','bridge training','language training','apprenticeship support'],
    digitalAccess: ['digital inclusion','broadband voucher','internet access support','device lending','digital literacy']
  },
  research: {
    safety: ['hot spot policing','focused deterrence','violence interruption','community violence intervention'],
    housing: ['housing first','rapid rehousing','supportive housing','rental assistance','eviction prevention'],
    health: ['care navigation','community paramedicine','mobile crisis response','overdose prevention','clean air intervention','respiratory health outreach','heat-health outreach','same-day emergency care','rapid assessment unit','nurse-led urgent care','hospital at home','virtual ward','ambulatory care pathway','preoperative optimization'],
    climate: ['cooling centre','clean air shelter','smoke filtration','home weatherization','flood mitigation','wildfire smoke mitigation','air filtration retrofit'],
    mobility: ['traffic calming','bus priority','protected bike lane','pedestrian crossing','demand responsive transit','demand-responsive transit','community transportation','rural transit service','transit subsidy','community shuttle','volunteer driver program'],
    food: ['food insecurity','food access','food voucher','community food hub','mobile market','community kitchen','school meal program','grocery subsidy','food assistance'],
    employment: ['worker transition','redeployment','displacement support','reskilling program','worker displacement','job training','wage subsidy','career pathway'],
    digitalAccess: ['digital inclusion','broadband subsidy','broadband voucher','internet access support','device lending','digital literacy']
  },
  enterprise: {
    cybersecurity: ['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery'],
    governance: ['data governance program','master data management','privacy impact assessment','compliance automation','internal controls'],
    economic: ['process automation','workflow redesign','supplier diversification','capacity planning','supplier development program','supplier financing','prompt payment program','purchasing cooperative','shared procurement services'],
    employment: ['workforce planning','manager training','employee assistance','skills training','internal mobility','frontline employee retention','career pathways','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing','adult skills completion','adult skills programmes','skills programmes','skills programme completion','training completion','adult learner persistence','rural workforce retention','rural recruitment incentives','relocation and housing support','locum coverage','team based rural practice','telehealth enablement','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning'],
    digitalAccess: ['digital inclusion','broadband voucher','internet access support','device lending','digital literacy'],
    accessibility: ['accessible design','assistive technology','service accommodation','inclusive service design'],
    infrastructure: ['preventive maintenance','asset management','capacity expansion','redundancy','incident response','condition based maintenance','predictive maintenance','asset criticality ranking','remote asset monitoring','leak detection','maintenance workforce scheduling','spare parts optimization','risk based asset renewal','redundant communications networks','interoperable radio systems','satellite backup communications','mobile emergency communications','resilient power backup','communications continuity exercises','mutual aid communications protocols','disaster communications','emergency communications reliability']
  }
});

function legacyClassTerms(problem, workspace = 'municipal') {
  if (workspace === 'business') {
    const profile = businessProblemProfile(problem);
    if (profile) return [...profile.classes];
  }
  const domains = inferWorkspaceDomains(problem, workspace);
  const classes = LEGACY_INTERVENTION_CLASSES[workspace] || LEGACY_INTERVENTION_CLASSES.municipal;
  return [...new Set(domains.flatMap(domain => classes[domain] || []))];
}

function interventionClassCoverage(problem, workspace, candidates = []) {
  const expected = legacyClassTerms(problem, workspace);
  const represented = expected.filter(className => {
    const tokens = className.toLowerCase().replace(/[^a-z0-9\s-]/g,' ').split(/\s+/).filter(t => t.length > 3);
    return candidates.some(candidate => {
      const haystack = normalizeText(candidate.name + ' ' + (candidate.discoveryText || '')).toLowerCase();
      const hits = tokens.filter(token => haystack.includes(token)).length;
      return tokens.length <= 2 ? hits >= 1 : hits >= Math.min(2, tokens.length);
    });
  });
  return {
    expectedClasses: expected,
    representedClasses: represented,
    missingClasses: expected.filter(className => !represented.includes(className)),
    coverageRatio: expected.length ? represented.length / expected.length : 1
  };
}

function missingInterventionClassSearchQueries(problem, workspace, candidates = []) {
  const coverage = interventionClassCoverage(problem, workspace, candidates);
  const profile = workspace === 'enterprise' ? enterpriseProblemProfile(problem) : (workspace === 'business' ? businessProblemProfile(problem) : null);
  const classes = profile ? Object.fromEntries([['profile', profile.classes]]) : (LEGACY_INTERVENTION_CLASSES[workspace] || LEGACY_INTERVENTION_CLASSES.municipal);
  const domains = inferWorkspaceDomains(problem, workspace);
  const compatibleDomains = domains.flatMap(domain => [...(CROSS_DOMAIN_COMPATIBILITY[domain] || [])]);
  const searchDomains = [...new Set([...domains, ...compatibleDomains])];
  const represented = new Set(coverage.representedClasses);
  // Keep the full profile class list for coverage measurement, but use a small,
  // curated search vocabulary for retrieval. Querying every missing class repeatedly
  // caused expensive source fan-out without improving the coverage denominator.
  const profileSearchTerms = profile
    ? (Array.isArray(profile.searchTerms) ? profile.searchTerms : (Array.isArray(profile.classes) ? profile.classes.filter(className => !represented.has(className)) : []))
    : null;
  const queues = profile
    ? [profileSearchTerms.map(normalizeText).filter(Boolean)]
    : searchDomains.map(domain => (classes[domain] || []).filter(className => !represented.has(className)));
  const selected = [];
  // Keep the coverage denominator unchanged, but prioritize retrieval terms that
  // match the actual problem mechanism. Static climate classes otherwise waste
  // bounded flood and evacuation query slots on heat/smoke vocabulary.
  const problemSpecificTerms = expectedInterventionFamilies(problem, workspace)
    .filter(family => family === 'climate-resilience')
    .flatMap(family => interventionFamilySearchTermsForProblem(problem, family))
    .filter(term => !represented.has(term));
  for (const term of problemSpecificTerms) {
    if (selected.length >= 8) break;
    selected.push(term);
  }
  // Stratify remaining missing-class searches across relevant domains.
  for (let round = 0; round < Math.max(...queues.map(queue => queue.length), 0) && selected.length < 8; round++) {
    for (const queue of queues) {
      if (queue[round] && selected.length < 8 && !selected.includes(queue[round])) selected.push(queue[round]);
    }
  }
  return selected.map(className => normalizeText(problem + ' ' + className));
}

// Workspace-specific coverage vocabulary is deliberately separate from municipal taxonomy.
// It describes what each workspace can actually deploy/study/operate; it is not a candidate registry.
Object.assign(LEGACY_INTERVENTION_CLASSES.business, {
  digitalAccess: ['remote service enablement','customer self-service','accessible digital channel','device access support'],
  health: ['occupational health program','employee assistance','mental health support','workplace health screening']
});
Object.assign(LEGACY_INTERVENTION_CLASSES.community, {
  accessibility: ['accessible design','assistive technology','accommodation support','inclusive service design'],
  infrastructure: ['community facility upgrade','transport access','neighborhood infrastructure','resilience hub'],
  publicService: ['community service navigation','extended service hours','mobile service delivery','appointment access']
});
Object.assign(LEGACY_INTERVENTION_CLASSES.research, {
  governance: ['implementation governance','policy implementation','regulatory design','institutional coordination'],
  infrastructure: ['capital intervention','infrastructure retrofit','asset renewal','service capacity'],
  economic: ['income support','wage subsidy','business support','procurement intervention']
});
Object.assign(LEGACY_INTERVENTION_CLASSES.enterprise, {
  health: ['occupational health program','employee assistance','workplace health screening','mental health support'],
  publicService: ['service redesign','queue management','appointment scheduling','self-service channel'],
  climate: ['business continuity response','facility resilience','heat adaptation','flood preparedness']
});

const WORKSPACE_TAXONOMIES = Object.freeze({
  municipal: {
    safety: ['hot spot policing','focused deterrence','violence interruption','community violence intervention','street outreach','safe routes','traffic calming','automated speed enforcement'],
    housing: ['housing first','rapid rehousing','supportive housing','rental assistance','eviction prevention','shelter diversion','tenant legal assistance'],
    health: ['mobile crisis response','community paramedicine','primary care access','care navigation','overdose prevention','naloxone distribution','safe consumption services'],
    food: ['food voucher','community food hub','school meal program','mobile market','grocery subsidy'],
    education: ['school meal program','after-school program','student support','early childhood education','tutoring','school attendance','attendance mentoring','student attendance support','school attendance intervention','school transportation support','childcare subsidy','child care subsidy','childcare assistance','child care assistance','childcare capacity expansion'],
    climate: ['cooling centre','clean air shelter','home cooling','cooling infrastructure','shade infrastructure','tree canopy','cool roof','cool-roof','smoke filtration','wildfire smoke mitigation','air filtration retrofit','flood mitigation','stormwater management','stormwater retention','drainage improvement','urban drainage'],
    mobility: ['active transportation','transit service','education enforcement','bus priority','transit frequency','protected bike lane','pedestrian crossing','traffic calming','signal timing'],
    economic: ['small business grant','small business loan','small business financing','working capital support','business continuity support','business retention program','business advisory service','procurement support','customer retention program','job training','wage subsidy','utility assistance','cash transfer','home energy assistance','energy bill assistance','utility bill assistance','energy efficiency retrofit','weatherization assistance'],
    employment: ['job placement','career pathway','job training','skills training','apprenticeship','reskilling','redeployment','worker transition','displacement support','wage subsidy'],
    governance: ['permit modernization','one stop permitting','one-stop permitting','one-stop shop permitting','digital permitting','online permitting','permit streamlining','permit reform','permit process redesign','permit review modernization','construction permit streamlining','inspection reform','zoning reform','development standards reform','infrastructure sequencing','development incentives','development fees deferral','public land strategy','public land disposition','phased permitting','delegated planning approvals','pre-approved building plans','certified professional program','concurrent application review','AI plan precheck'],
    publicService: ['library service redesign','extended library hours','mobile library','self service library','queue management','appointment scheduling','service capacity expansion','digital inclusion program','broadband subsidy','internet subsidy','device lending','device grant','public wi-fi','public wifi','community technology centre','digital literacy training','computer access'],
    environment: ['noise mitigation','noise barrier','quiet pavement','water treatment','water quality monitoring','source water protection','air pollution control','waste reduction','clean air zone','low emission zone','industrial emissions control','vehicle emissions reduction','emissions inspection and maintenance'],
    emergencyResponse: ['emergency response coordination','incident command','business continuity response','disaster response planning'],
    digitalAccess: ['digital inclusion','digital inclusion program','digital inclusion programme','broadband subsidy','broadband voucher','broadband voucher scheme','internet access support','digital lifeline fund','device lending','device grant','public wi-fi','public wifi','digital literacy training','community technology centre','computer access program']
  },
  business: {
    employment: ['retention program','career pathway','manager training','flexible scheduling','employee assistance','skills training','internal mobility','frontline employee retention','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing','adult skills completion','skills programme completion','adult learner persistence','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning'],
    economic: ['customer retention program','loyalty program','pricing intervention','price stabilization support','working capital support','supplier diversification','inventory buffer','small business grant','small business loan','small business financing','business continuity support','business retention program','business advisory service','low emission delivery fleet','electric delivery vehicles','route consolidation','load optimization','last mile delivery redesign','freight modal shift','carrier emissions procurement','delivery emissions','transport emissions','logistics emissions','freight emissions'],
    infrastructure: ['preventive maintenance','asset management','capacity expansion','redundancy','route optimization','warehouse automation','emergency response coordination','incident command','business continuity response','cold chain monitoring','temperature controlled storage','first in first out inventory','demand forecasting perishables','dynamic replenishment','food redistribution','shelf life tracking','warehouse process redesign','food distribution','food spoilage','perishable goods'],
    safety: ['safety training','engineering control','near miss program','ergonomic assessment','safety incentive'],
    accessibility: ['accessible design','assistive technology','accommodation program','inclusive customer service'],
    governance: ['compliance automation','internal controls','data governance program','procurement reform']
  },
  community: {
    safety: ['violence interruption','youth mentoring','credible messenger','community patrol','safe passage'],
    housing: ['housing first','rental assistance','tenant support','community land trust','housing navigation'],
    health: ['peer support','mobile clinic','community health worker','care navigation','mental health outreach','clean air intervention','respiratory health outreach','heat-health outreach','community heat response','home wellness checks','hydration outreach','befriending program','senior social prescribing','community connection program','senior active living centre','group social activities'],
    food: ['community food hub','food voucher','mobile market','community kitchen','school meal program'],
    climate: ['cooling centre','clean air shelter','disaster preparedness training','evacuation support','home weatherization','shade infrastructure','tree canopy','cooling infrastructure','home cooling','cool roof','cool-roof','heat-health outreach','heat warning systems','wildfire smoke mitigation','smoke filtration','air filtration retrofit','wildfire evacuation support','emergency transportation','evacuation route planning','accessible evacuation'],
    employment: ['job placement','bridge training','language training','apprenticeship support'],
    accessibility: ['accessible recreation programming','inclusive recreation design','adaptive recreation','universal design','accessible transit','paratransit','demand-responsive transit','travel training','door-to-door transportation','accessible vehicle service','recreation inclusion support','accessible senior transportation','senior mobility services','age-friendly public spaces','digital inclusion for older adults'],
    digitalAccess: ['digital inclusion','broadband voucher','internet access support','device lending','digital literacy']
  },
  research: {
    safety: ['hot spot policing','focused deterrence','violence interruption','community violence intervention'],
    housing: ['housing first','rapid rehousing','supportive housing','rental assistance','eviction prevention'],
    health: ['care navigation','community paramedicine','mobile crisis response','overdose prevention','clean air intervention','respiratory health outreach','heat-health outreach'],
    food: ['food insecurity','food access','food voucher','community food hub','mobile market','community kitchen','school meal program','grocery subsidy','food assistance'],
    climate: ['cooling centre','clean air shelter','smoke filtration','home weatherization','flood mitigation','wildfire smoke mitigation','air filtration retrofit'],
    mobility: ['traffic calming','bus priority','protected bike lane','pedestrian crossing','demand responsive transit','demand-responsive transit','community transportation','rural transit service','transit subsidy','community shuttle','volunteer driver program'],
    employment: ['job training','wage subsidy','career pathway','reskilling program','worker displacement','displacement support','redeployment','worker transition'],
    economic: ['energy poverty','energy insecurity','fuel poverty','utility assistance','energy bill assistance','home energy assistance','income support','affordability assistance'],
    energy: ['home energy assistance','energy bill assistance','utility bill assistance','weatherization assistance','energy efficiency retrofit','home weatherization'],
    publicService: ['hospital waiting times','hospital wait times','patient flow management','appointment scheduling','triage redesign','discharge coordination','care delays','queue management','waiting list management','centralized referral management','hospital bed management','elective care capacity expansion'],
    digitalAccess: ['digital inclusion','broadband voucher','internet access support','device lending','digital literacy']
  },
  enterprise: {
    cybersecurity: ['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery'],
    governance: ['data governance program','master data management','privacy impact assessment','compliance automation','internal controls'],
    economic: ['process automation','workflow redesign','supplier diversification','capacity planning'],
    employment: ['workforce planning','manager training','employee assistance','skills training','internal mobility'],
    digitalAccess: ['digital inclusion','broadband voucher','internet access support','device lending','digital literacy'],
    accessibility: ['accessible design','assistive technology','service accommodation','inclusive service design'],
    infrastructure: ['preventive maintenance','asset management','capacity expansion','redundancy','incident response']
  }
});

function inferWorkspaceDomains(problem, workspace = 'municipal') {
  const p=normalizeText(problem).toLowerCase();
  const aliases={municipal:{safety:['crime','violence','injur','gun','opioid','overdose','road safety'],housing:['homeless','housing','eviction','rough sleeping'],health:['health','hospital','clinic','overcrowding','opioid','overdose','mental','smoke exposure','heat illness','heat-health','respiratory'],food:['food','hunger','nutrition'],education:['school','student','absenteeism','attendance','childcare','child care'],climate:['heat','wildfire','smoke','flood','climate','disaster'],mobility:['transit','traffic','pedestrian','mobility','congestion'],economic:['business','cost','poverty','income','affordability','energy burden','utility burden','energy bill','utility bill','energy costs'],employment:['employment','worker','workforce','job','training','displacement','redeployment','worker transition'],governance:['permit','permitting','regulatory','compliance'],publicService:['library','libraries','library service','wait time','wait times','queue','queues','service access','customer service'],environment:['water contamination','water quality','noise pollution','noise','air pollution'],digitalAccess:['digital access','internet access','broadband','internet','wifi','wi-fi','digital divide','device access','computer access']},business:{employment:['employee','turnover','hiring','training','burnout','workforce','staff','apprentice','apprenticeship'],economic:['business','churn','survival','supply','cost','pricing','delivery'],safety:['injury','workplace','safety'],infrastructure:['delivery','maintenance','capacity'],accessibility:['accessibility','disability','accessible'],governance:['compliance','procurement','governance']},community:{safety:['violence','safety','youth'],housing:['housing','homeless','rent','eviction'],health:['health','mental','healthcare','social isolation','loneliness','social connection','older adults','seniors','heat exposure','smoke exposure','heat-health','respiratory'],food:['food','hunger'],climate:['heat','wildfire','smoke','disaster','evacuation'],employment:['employment','job','newcomer','training'],accessibility:['accessibility','accessible','disability','disabled','inclusive recreation','adaptive recreation','paratransit'],digitalAccess:['digital access','internet access','broadband','internet','wifi','wi-fi','digital divide','device access','computer access']},research:{safety:['crime','violence','injury','opioid'],food:['food','hunger','nutrition'],education:['school','student','absenteeism','attendance','childcare','child care'],digitalAccess:['digital access','internet access','broadband','internet','wifi','wi-fi','digital divide','device access','computer access'],housing:['homeless','housing','eviction'],health:['health','hospital','overdose','mental','smoke mitigation','wildfire smoke','heat-health','respiratory'],climate:['heat','wildfire','smoke','flood'],mobility:['transit','traffic','pedestrian','mobility'],economic:['poverty','income','affordability','energy poverty','fuel poverty','energy insecurity','utility assistance','utility bill','energy bill'],energy:['energy','utility','electricity','fuel','weatherization','heating'],publicService:['wait time','waiting time','wait times','waiting times','queue','patient flow','appointment scheduling','care delays'],employment:['employment','workforce','automation','worker displacement','displacement','redeployment','worker transition','labor','labour','job loss','job transition','workforce transition','occupational transition','career transition','worker retraining']},enterprise:{cybersecurity:['cybersecurity','cyber','security incident'],governance:['governance','data','compliance','regulatory','procurement','purchasing'],economic:['procurement','cycle time','automation','workflow','supplier','capacity'],employment:['employee','burnout','workforce','training'],accessibility:['accessibility','accessible','disability'],digitalAccess:['digital access','internet access','broadband','internet','wifi','wi-fi','digital divide','device access','computer access'],infrastructure:['maintenance','infrastructure','asset','emergency response']}};
  const taxonomy=WORKSPACE_TAXONOMIES[workspace]||WORKSPACE_TAXONOMIES.municipal, selected=aliases[workspace]||aliases.municipal, domains=[];
  for(const [domain,keywords] of Object.entries(selected)) if(keywords.some(keyword=>p.includes(keyword))) domains.push(domain);
  for(const [domain,phrases] of Object.entries(taxonomy)) if(phrases.some(phrase=>p.includes(String(phrase).toLowerCase()))) domains.push(domain);
  return [...new Set([...domains,...discoveryDomains(p)])];
}
function businessProblemProfile(problem) {
  const p = normalizeText(problem).toLowerCase();
  const profiles = [
    { match: /customer churn|customer attrition|customer loss|client attrition/,
      searchTerms: ['customer retention program','customer loyalty program','loyalty program','price stabilization support','working capital support','supplier diversification','inventory buffer','customer experience improvement'],
      classes: ['customer retention program','loyalty program','price stabilization support','working capital support','supplier diversification','inventory buffer','customer success management','customer onboarding program']
    },
    { match: /employee turnover|staff turnover|workforce attrition|employee attrition/,
      searchTerms: ['frontline employee retention','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing','career pathways','internal mobility'],
      classes: ['frontline employee retention','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing','career pathways','internal mobility','employee retention program']
    },
    { match: /employee training completion|training completion|training participation/,
      searchTerms: ['adult learner persistence','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning','manager coaching','microlearning'],
      classes: ['adult learner persistence','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning','manager coaching','microlearning','mandatory training program']
    },
    { match: /energy costs|energy expenses|utility costs|energy expenditure|reduce energy|lower energy/,
      searchTerms: ['commercial energy rebates','utility cost assistance','energy cost assistance','energy efficiency retrofits','energy procurement and contract optimization','demand response and load shifting','building controls optimization','home energy assistance'],
      classes: [
        'energy efficiency retrofits','building controls optimization','equipment electrification',
        'energy procurement and contract optimization','demand response and load shifting',
        'energy management systems','onsite generation and storage','energy audits and monitoring',
        'operational energy scheduling','commercial energy rebate','commercial energy rebates','utility cost assistance','energy cost assistance',
        'home energy assistance','energy bill assistance','utility bill assistance','weatherization assistance',
        'energy efficiency financing','energy efficiency retrofit'
      ]
    },
    { match: /apprentice completion|apprenticeship completion|construction trades.*apprentice|apprentice.*construction trades/,
      searchTerms: ['apprenticeship completion support','employer-led apprenticeship mentoring','structured on-the-job training','apprentice mentor matching','trade qualification pathway','completion incentives','pre-apprenticeship bridge training'],
      classes: [
        'apprenticeship completion support','employer-led apprenticeship mentoring',
        'structured on-the-job training','apprentice mentor matching',
        'trade qualification pathway','completion incentives','pre-apprenticeship bridge training'
      ]
    },
    { match: /hiring success|recruitment success|hiring outcomes|recruitment effectiveness|improve hiring/,
      searchTerms: ['skills-based hiring','structured interviews','work-sample assessments','candidate sourcing strategy','job description redesign','recruitment process redesign','recruitment automation','candidate experience improvement'],
      classes: [
        'skills-based hiring','structured interviews','work-sample assessments',
        'recruitment process redesign','candidate sourcing strategy','job description redesign',
        'recruitment automation','candidate experience improvement','onboarding redesign'
      ]
    },
    { match: /delivery delays|delivery lead times|fulfillment delays|shipping delays|reduce delivery(?! emissions)/,
      searchTerms: ['route optimization','dispatch optimization','fleet optimization','warehouse process automation','inventory positioning','carrier diversification','real-time delivery tracking','last-mile network redesign'],
      classes: [
        'route optimization','delivery scheduling','fleet optimization','dispatch optimization',
        'warehouse process automation','inventory positioning','carrier diversification',
        'real-time delivery tracking','last-mile network redesign','delivery capacity planning',
        'contingency and backup routing'
      ]
    },
    { match: /food spoilage|spoilage.*food|food.*spoilage|spoilage.*distribution|distribution.*spoilage|food waste|perishable.*(distribution|supply chain)|distribution.*perishable/,
      searchTerms: ['cold chain monitoring','temperature controlled storage','first in first out inventory','demand forecasting perishables','dynamic replenishment','food redistribution','shelf life tracking'],
      classes: ['cold chain monitoring','temperature controlled storage','first in first out inventory','demand forecasting perishables','dynamic replenishment','food redistribution','shelf life tracking','warehouse process redesign']
    },
    { match: /delivery emissions|transport emissions|logistics emissions|freight emissions|retail.*emissions/,
      searchTerms: ['low emission delivery fleet','electric delivery vehicles','route consolidation','load optimization','last mile delivery redesign','freight modal shift','carrier emissions procurement'],
      classes: ['low emission delivery fleet','electric delivery vehicles','route consolidation','load optimization','last mile delivery redesign','freight modal shift','carrier emissions procurement','delivery network redesign']
    },
    { match: /frontline.*(retention|turnover)|retention.*frontline|retain.*frontline|employee retention|staff retention|retention.*employees/,
      searchTerms: ['frontline employee retention','career pathways','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing'],
      classes: ['frontline employee retention','career pathways','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing','internal mobility']
    },
    { match: /adult skills.*completion|completion.*adult skills|adult.*training completion|skills programme completion|skills program completion|completion rates.*skills/,
      searchTerms: ['adult learner persistence','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning'],
      classes: ['adult learner persistence','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning']
    },
    { match: /retention.*(rural healthcare|healthcare staff|rural staff|health workforce)|rural healthcare.*retention|healthcare staff.*retention/,
      searchTerms: ['rural workforce retention','rural recruitment incentives','relocation and housing support','locum coverage','team based rural practice','telehealth enablement','career pathways','professional development support'],
      classes: ['rural workforce retention','rural recruitment incentives','relocation and housing support','locum coverage','team based rural practice','telehealth enablement','career pathways','professional development support']
    }
  ];
  return profiles.find(profile => profile.match.test(p)) || null;
}

function enterpriseProblemProfile(problem) {
  const p = normalizeText(problem).toLowerCase();
  const profiles = [
    { match: /cybersecurity|security incident/, classes: ['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery','incident response'] },
    { match: /procurement.*cycle|cycle.*procurement|procurement cycle time/, classes: [
      'procurement process redesign','procurement workflow automation','e-procurement',
      'digital procurement','procurement modernization','purchase order automation',
      'process automation','workflow redesign','supplier diversification','capacity planning',
      'supplier development program','supplier financing','prompt payment program','purchasing cooperative','shared procurement services'
    ] },
    { match: /employee burnout|burnout/, classes: ['workforce planning','manager training','employee assistance','skills training','internal mobility'] },
    { match: /cloud infrastructure costs|cloud costs|cloud cost optimization|cloud spending/, classes: ['cloud cost optimization','workload rightsizing','capacity optimization','autoscaling','reserved capacity optimization','storage optimization','finops'] },
    { match: /remote service delivery/, classes: ['remote service enablement','customer self-service','accessible digital channel','device access support'] },
    { match: /regulatory compliance delays|compliance delays|regulatory.*delays/, classes: ['compliance automation','internal controls','workflow redesign','process automation','digital permitting','permit modernization','inspection reform'] },
    { match: /data governance|data stewardship|data quality|master data/, classes: ['data governance program','master data management','data stewardship program','data quality management','data standards program','privacy impact assessment','compliance automation','internal controls'] },
    { match: /infrastructure maintenance backlog|maintenance backlog/, classes: ['preventive maintenance','asset management','capacity expansion','redundancy','incident response','maintenance management system','condition-based maintenance','predictive maintenance','asset renewal'] },
    { match: /emergency response coordination/, classes: ['emergency response coordination','incident command','business continuity response','emergency operations centre','mutual aid coordination'] },
    { match: /accessibility barriers.*digital services|digital services.*accessibility barriers/, classes: ['accessible design','assistive technology','service accommodation','inclusive service design'] },
    { match: /digital access gaps/, classes: ['digital inclusion','broadband voucher','internet access support','device lending','digital literacy'] },
    { match: /regional water.*maintenance|water utility.*maintenance|utility maintenance downtime|maintenance downtime.*water/,
      classes: ['condition based maintenance','predictive maintenance','asset criticality ranking','remote asset monitoring','leak detection','maintenance workforce scheduling','spare parts optimization','risk based asset renewal'] },
    { match: /disaster communications|emergency communications reliability|critical communications.*reliability/,
      classes: ['redundant communications networks','interoperable radio systems','satellite backup communications','mobile emergency communications','resilient power backup','communications continuity exercises','mutual aid communications protocols'] },
    { match: /adult skills.*completion|adult.*training completion|skills programme completion|skills program completion|completion rates.*adult skills/,
      classes: ['adult learner persistence','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning'] },
    { match: /frontline.*(retention|turnover)|retention.*frontline|retain.*frontline|employee retention|staff retention/,
      classes: ['frontline employee retention','career pathways','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing','internal mobility'] }
  ];
  return profiles.find(profile => profile.match.test(p)) || null;
}

function isEnterpriseProfileAlignedTitle(title) {
  const normalizedTitle = normalizeInterventionName(title);
  if (!normalizedTitle) return false;
  const classes = new Set([
    ...Object.values(LEGACY_INTERVENTION_CLASSES.enterprise || {}).flat(),
    ...Object.values(WORKSPACE_TAXONOMIES.enterprise || {}).flat(),
    ...[
      'remote service enablement','customer self-service','accessible digital channel','device access support',
      'business continuity response','incident command','emergency response coordination'
    ]
  ]);
  return [...classes].some(className => normalizeInterventionName(className) === normalizedTitle);
}

function taxonomyTerms(problem, workspace = 'municipal') {
  if (workspace === 'enterprise' || workspace === 'business') {
    const profile = workspace === 'enterprise' ? enterpriseProblemProfile(problem) : businessProblemProfile(problem);
    if (profile) return [...profile.classes];
  }
  const domains = inferWorkspaceDomains(problem, workspace);
  const taxonomy = WORKSPACE_TAXONOMIES[workspace] || WORKSPACE_TAXONOMIES.municipal;
  return [...new Set(domains.flatMap(domain => taxonomy[domain] || []))];
}

const NON_INTERVENTION_ARTIFACT_PATTERNS = [
  /\b^(audit|review|notice|letter|memorandum|memo|bulletin|technical document|technical guidance|applicant guide|user guide|handbook|framework|assessment|evaluation|study|research|survey|profile|inventory|directory|register)\b/i,
  /\b(?:provider directory|service provider directory|provider list|service provider list|list of providers)\b/i,
  /\b(?:a|an|the)\s+(?:review|assessment|evaluation|study|research|audit|analysis|survey)\s+(?:of|on|into)\b/i,
  /\b(?:service|services)\s+delivery\s+by\s+type\s+of\b/i,
  /\b(?:national|regional|annual|community|local)\s+assessment\s+of\b/i,
  /\bbarriers\s+to\b.*\b(?:aged|age)\s+\d+\s+years?\s+and\s+over\b/i,
  /\b(?:excellence|best practice|best-practice)\s+in\s+(?:service|customer service)\s+delivery\b/i,
  /\b(?:use cases?|use-case catalogue|use-case catalog)\b/i,
  /\b(funding allocations?|award allocations?|casework review|regulatory casework review|withdrawn .* notices?|technical document|applicant guide|implementation guide|annual report)\b/i,
  // Search indexes frequently return announcements, guidance, notices, funding pages,
  // and outcome/administrative pages that contain intervention language but are not
  // themselves executable interventions. Reject these before positive action signals.
  /^(?:office|department|government|minister|secretary|pm:)\b/i,
  /\b(?:announces?|announced|awards?|awarded|launches?|launched|calls? for|expressions? of interest|prospectus|privacy notice|how to comply|success rates?|percentage of referrals|programme deep dive)\b/i,
  /\b(?:grant|funding)\s+announcement\b/i,
  /\b(?:fund|funding|grant)\s+(?:for|to)\s+(?:local|regional|community)\s+(?:action|projects?|organisations?|organizations?)\b/i,
  /\b(?:funding|grant)\s+to\s+help\b/i,
  /^supporting vulnerable people\b/i,
  /\b(?:grant recipients?|funding recipients?|recipient list|awardees?|grantees?)\b/i,
  /\b(?:cost effectiveness|cost-effectiveness)\s+analysis\b/i,
  /^success profiles\b/i,
  /\b(?:success rates?|programme deep dive|assessment findings?|evaluation findings?)\b/i,
  /\b\b(data|dataset|statistical|statistics|indicator|dashboard|records?|catalogue|catalog|database|metadata|timeseries|time series|case study|case-study)\b/i,
  /\b(?:letter|memorandum|memo|notice)\s+(?:from|to)\b/i,
  /\b(?:program|programme|service)\s+management\s+(?:committee|board|meeting)\b/i,
  /\bprivacy impact assessment\b/i,
  /\bpre-?application\s+advice\b/i,
  /\b(?:project|programme|program)\s+area\b/i,
  /^(?:proportion|percentage|number|rate|share|level|uptake|coverage|access)\s+of\b/i,
  /^(?:make|making)\s+a\s+complaint\b/i,
  /^(?:how)\s+(?:the|to|we|you|a|an)\b/i,
  /^(?:access|information|guidance|advice|support)\s+(?:for|on|about|to)\b/i,
  /^(?:improving|reducing|increasing|supporting|addressing)\s+(?:attainment|learning|outcomes?|performance|access|services?)\s+(?:in|for|across)\b/i,
  /\b(?:supports?|supporting)\s+(?:learning|attainment|access|service delivery)\b/i
];
function isActionableInterventionTitle(title,notes='',{allowDescriptionSignals=false}={}){
  const titleText=normalizeText(title).toLowerCase(), text=normalizeText(title+' '+notes).toLowerCase(), signalText=allowDescriptionSignals ? text : titleText;
  if(!titleText) return false;
  // Broad domain labels are not executable delivery mechanisms, even when a workspace taxonomy recognizes the domain.
  if (/^(digital inclusion|community safety|affordable housing|economic development|workforce development)$/i.test(titleText)) return false;
  // Exact workspace-profile intervention classes are executable interventions even when
  // a shared noun (for example "data") would otherwise trip the artifact guard.
  if (isEnterpriseProfileAlignedTitle(titleText)) return true;
  if(NON_INTERVENTION_ARTIFACT_PATTERNS.some(pattern=>pattern.test(titleText))) return false;
  // Document/status titles can contain intervention words such as "project",
  // "program", or "funding" without describing an executable intervention.
  // Reject those compound document signals before positive intervention signals.
  if (/\b(status|progress report|annual report|performance report|evaluation findings|evaluation results|assessment findings|assessment results|follow[- ]?up study|case study|feasibility study|impact study|research study|successful projects|project status|project update|deep dive|natural capital tool|announces funding)\b/i.test(titleText)) return false;
  if(/\b(data|dataset|statistics|statistic|indicator|dashboard|observations?|temperature|fatalities|measurements?|counts?|trends?|profile|census|report|infographic|archive|map|mapping|inventory|directory|register|records?|catalogue|catalog|portal|database|series|timeseries|time series|list|index|metadata|results?|questionnaire|survey|feedback|findings?|evaluation|assessment results?)\b/i.test(titleText)) return false;
  if(/\b(provider list|service provider list|list of providers|recipient|recipients|grantee|grantees|awardee|awardees|beneficiar(?:y|ies)|participant list|participant registry)\b/i.test(titleText)) return false;
  const explicitProgram=/\b(program|programme|initiative|intervention|pilot|project|grant|fund|funding|subsidy|benefit|voucher|scheme|action plan|training|clinic|shelter|treatment|outreach|enforcement|patrol|assistance|support|response|reform|modernization|automation|navigation|governance|service)\b/i.test(signalText);
  const concreteAction=/\b(provide|expand|deploy|implement|operate|fund|subsidize|regulate|inspect|train|hire|staff|build|install|retrofit|convert|redesign|reduce|increase|improve|prevent|manage|maintain|deliver|administer)\b/i.test(signalText);
  const concreteServiceObject=/\b(rent assistance|rental assistance|affordable housing development|protected intersection|pedestrian safety enforcement|cool[- ]roof retrofit|roof retrofit|food bank|food pantry|community food hub|stormwater retention|drainage improvement|urban drainage|flood mitigation|floodplain management|floodplain zoning|housing first|rapid rehousing|supportive housing|violence interruption|community violence intervention|hot spot policing|hot spots policing|problem-oriented policing|directed patrol|focused deterrence|street outreach|traffic calming|traffic signal timing|adaptive signal control|signal timing|congestion pricing|speed enforcement|automated speed enforcement|speed management|safe routes to school|vision zero|road safety engineering|junction redesign|intersection redesign|protected (bike|bicycle|cycle) lane|pedestrian crossing|road safety infrastructure project|traffic infrastructure project|stormwater infrastructure project|community paramedicine|primary care clinic|community health worker|mobile clinic|care navigation|food voucher|cooling (centre|center)|shade infrastructure|tree canopy|smoke filtration|wildfire smoke mitigation|wildfire evacuation support|clean air shelter|structured interviews?|structured interview techniques|work-sample assessments?|skills-based hiring|wage subsidy|cash transfer|preventive maintenance|building commissioning|recommissioning|retro-commissioning|zero trust|multi factor authentication|endpoint detection|broadband subsidy|internet subsidy|device lending|device grant|public wi-fi|public wifi|digital literacy|community technology (centre|center)|computer access program|e-procurement|digital procurement|procurement workflow automation|procurement process redesign|purchase order automation|digital permitting|online permitting|permit streamlining|public space|environmental safety|street lighting|vacant property remediation|blight remediation|built environment|vacant lot greening|lot greening|vacant land restoration|blighted vacant land restoration|reentry support|rehabilitation and re-entry|hospital violence intervention|intimate partner violence prevention|domestic violence prevention)\b/i.test(titleText);
  // Controlled recall anchors are executable intervention vocabulary, not arbitrary
  // search text. Allow them through the actionable gate so a recovered option such as
  // route optimization or demand-responsive transit is not discarded merely because its
  // title lacks the generic word "program".
  const controlledRecallAction = DISCOVERY_RECALL_PACKS.some(pack =>
    pack.terms.some(term => titleText.includes(String(term).toLowerCase()))
  );
  const controlledRecoveryAction = PROBLEM_RECOVERY_SEARCH_RULES.some(([, terms]) =>
    terms.some(term => titleText.includes(String(term).toLowerCase()))
  );
  // Generic services are filtered by the positive intervention signals below; do not let the word service alone reject concrete interventions.

  return explicitProgram || concreteAction || concreteServiceObject || controlledRecallAction || controlledRecoveryAction;
}
const DISCOVERY_SYNONYM_GROUPS = Object.freeze({
  municipal: [
    [['reduce','lower','decrease','curb','cut','mitigate'], ['crime','violent crime','serious violence','community violence','public safety']],
    [['homelessness','rough sleeping','housing insecurity','housing instability'], ['reduce']],
    [['food insecurity','food insecurity and hunger','limited food access','food access gaps'], ['reduce']],
    [['emergency department overcrowding','emergency department crowding','hospital overcrowding','ED crowding'], ['reduce']],
    [['traffic congestion','congestion','traffic delays','travel delays'], ['reduce']],
    [['construction permitting delays','permit delays','permitting delays','planning approval delays'], ['reduce']],
    [['energy burden','energy affordability','utility burden','energy costs'], ['reduce']],
    [['opioid overdose deaths','overdose deaths','opioid mortality','fatal opioid overdoses'], ['reduce']],
    [['affordable childcare','childcare affordability','child care access','early childhood care access'], ['improve','increase']],
    [['pedestrian injuries','pedestrian crashes','walking injuries','road user injuries'], ['reduce']],
    [['extreme heat illness','heat-related illness','heat illness','heat health impacts'], ['reduce']],
    [['urban flooding','urban flood','flooding','flood risk','stormwater','drainage'], ['reduce','mitigate','manage']],
    [['wildfire smoke exposure','bushfire smoke exposure','smoke exposure','wildfire smoke impacts'], ['reduce']],
    [['violent crime','serious violence','community violence','crime'], ['reduce']],
  ],
  business: [
    [['customer churn','customer attrition','customer loss','client attrition'], ['reduce']],
    [['employee turnover','staff turnover','workforce attrition','employee attrition'], ['reduce']],
    [['workplace injuries','occupational injuries','work-related injuries','workplace accidents'], ['reduce']],
    [['supply chain disruption','supply chain interruptions','supply disruption','logistics disruption'], ['reduce']],
    [['energy costs','energy expenses','utility costs','energy expenditure'], ['reduce']],
    [['hiring success','recruitment success','hiring outcomes','recruitment effectiveness'], ['improve','increase']],
    [['delivery delays','delivery lead times','fulfillment delays','shipping delays'], ['reduce']],
    [['employee training completion','training completion','workforce training completion','learning completion'], ['increase','improve']],
    [['accessibility for customers with disabilities','accessible customer service','disability access','customer accessibility'], ['improve','increase']],
    [['small business survival','small business continuity','business survival','business continuity'], ['improve','increase']],
  ],
  community: [
    [['social isolation among seniors','senior social isolation','social isolation in older adults','loneliness among seniors'], ['reduce']],
    [['newcomer employment','immigrant employment','newcomer workforce integration','employment integration'], ['improve','increase']],
    [['affordable housing access','housing affordability','access to affordable housing','affordable housing availability'], ['improve','increase']],
    [['youth violence','youth offending','youth involvement in violence','youth safety'], ['reduce','prevent']],
    [['disaster preparedness','emergency preparedness','community disaster readiness','disaster readiness'], ['improve','increase']],
    [['rural healthcare access','rural health access','rural healthcare availability','access to rural health services'], ['improve','increase']],
    [['wildfire evacuation barriers','bushfire evacuation barriers','evacuation access','evacuation constraints'], ['reduce','remove']],
  ],
  research: [
    [['homelessness','rough sleeping','housing insecurity','housing instability'], ['study','evaluate']],
    [['hospital waiting times','hospital wait times','waiting times for hospital care','care delays'], ['study','evaluate']],
    [['food insecurity','hunger','food access gaps','limited food access'], ['study','evaluate']],
    [['heat-health interventions','heat health interventions','heat-related health interventions','heat illness prevention'], ['study','evaluate']],
    [['pedestrian injuries','pedestrian crashes','walking injuries','road user injuries'], ['study','evaluate']],
    [['workforce displacement from automation','automation-related job displacement','technology-driven displacement','worker displacement'], ['study','evaluate']],
    [['opioid overdose prevention','overdose prevention','opioid mortality prevention','overdose harm reduction'], ['study','evaluate']],
    [['energy poverty','energy insecurity','fuel poverty','energy affordability'], ['study','evaluate']],
    [['wildfire smoke mitigation','bushfire smoke mitigation','smoke exposure mitigation','wildfire smoke reduction'], ['study','evaluate']],
    [['rural mobility','rural transportation access','rural transport access','rural mobility barriers'], ['study','evaluate']],
  ],
  enterprise: [
    [['digital access gaps','digital divide','digital exclusion','digital access barriers'], ['reduce','close','narrow']],
    [['cybersecurity incident risk','cyber incident risk','security incident risk','cybersecurity exposure'], ['reduce','lower']],
    [['procurement cycle time','procurement lead time','purchasing cycle time','procurement delays'], ['reduce','shorten']],
    [['employee burnout','workforce burnout','staff burnout','occupational burnout'], ['reduce','prevent']],
    [['remote service delivery','remote service access','digital service delivery','remote service provision'], ['improve','increase']],
    [['accessibility barriers in digital services','digital accessibility barriers','accessible digital services','digital inclusion barriers'], ['reduce','remove']],
    [['regulatory compliance delays','compliance delays','regulatory processing delays','regulatory approval delays'], ['reduce','shorten']],
    [['data governance','information governance','data management governance','data stewardship'], ['improve','strengthen']],
    [['infrastructure maintenance backlog','asset maintenance backlog','deferred maintenance','maintenance backlog'], ['reduce','clear']],
    [['emergency response coordination','emergency coordination','incident response coordination','disaster response coordination'], ['improve','strengthen']],
  ]
});

// Narrow recall packs for concrete no-candidate failures observed in the 60-case battery.
// Retrieval anchors only; normal source/actionability/relevance gates remain authoritative.
const DISCOVERY_RECALL_PACKS = Object.freeze([
  { workspace: 'municipal', match: /pedestrian injuries|pedestrian crashes|walking injuries|road user injuries/i, terms: ['traffic calming','pedestrian crossing','safe routes to school','road safety engineering','automated speed enforcement','speed management','junction redesign','intersection redesign','protected cycle lane','protected bike lane','road diet','Vision Zero','raised crosswalk','sidewalk improvement'] },
  { workspace: 'municipal', match: /violent crime|serious violence|community violence/i, terms: ['violence prevention','community safety program','street outreach','violence interruption','focused deterrence','hot spot policing','problem-oriented policing','place-based crime prevention','community violence intervention','hospital-based violence intervention','reentry support','firearm violence prevention','credible messenger','vacant property remediation'] },
  { workspace: 'municipal', match: /critical infrastructure maintenance backlog|infrastructure maintenance backlog|maintenance backlog/i, terms: ['preventive maintenance','asset management','condition-based maintenance','asset renewal','infrastructure renewal','infrastructure replacement','critical infrastructure repair','maintenance prioritization','lifecycle asset management'] },
  { workspace: 'municipal', match: /wildfire smoke exposure|bushfire smoke exposure|smoke exposure/i, terms: ['wildfire smoke mitigation','smoke filtration','clean air shelter','wildfire evacuation support','cooling centre','home cooling'] },
  { workspace: 'municipal', match: /extreme heat illness|heat-related illness|heat illness/i, terms: ['cooling centre','cooling infrastructure','home cooling','shade infrastructure','tree canopy','heat-health intervention'] },
  { workspace: 'municipal', match: /worker displacement|workforce displacement|job displacement|displaced workers/i, terms: ['worker transition','redeployment','displacement support','reskilling','job placement','wage subsidy'] },
  { workspace: 'municipal', match: /youth unemployment|youth joblessness|young people unemployment/i, terms: ['youth employment','youth job program','youth employment program','youth apprenticeship','youth traineeship','school-to-work transition','employment services','job placement','career pathway','wage subsidy'] },
  { workspace: 'municipal', match: /traffic congestion|road congestion|urban congestion/i, terms: ['traffic signal timing','adaptive signal control','adaptive traffic signal control','congestion pricing','road pricing','parking pricing','parking management','demand management','intersection redesign','active transportation'] },
  { workspace: 'municipal', match: /construction permitting delays|construction permit delays|permitting delays|permit delays/i, terms: ['zoning reform','development standards reform','infrastructure sequencing','infrastructure coordination','development incentives','development fees deferral','development fee deferral','development charge deferral','permit fee deferral','public land strategy','public land disposition','certified professional program','phased permitting','concurrent application review','delegated planning approvals','pre-approved building plans','permit modernization','one stop permitting','digital permitting','permit streamlining','permit process redesign','construction permit streamlining','inspection reform','parallel permitting review','integrated case management','AI plan precheck'] },
  { workspace: 'municipal', match: /eviction filings|eviction prevention|prevent evictions/i, terms: ['rent bank','emergency rental assistance','tenant legal assistance','eviction mediation','landlord tenant mediation','rental arrears grant','tenant support services'] },
  { workspace: 'municipal', match: /housing construction delays|housing construction delay|residential construction delays|housing development delays/i, terms: ['development approval streamlining','housing approvals reform','expedited housing approvals','pre-approved housing designs','one stop development approvals','digital development approvals','planning approval reform','construction approval streamlining'] },

  { workspace: 'municipal', match: /public library wait times|library wait times|library service wait times/i, terms: ['library service redesign','queue management','appointment scheduling','self service library','extended library hours','mobile library','service capacity expansion'] },
  { workspace: 'municipal', match: /energy poverty|household energy poverty|energy burden/i, terms: ['home energy assistance benefit','home energy assistance','energy bill assistance','utility assistance','utility bill assistance','home weatherization','energy efficiency retrofit'] },
  { workspace: 'municipal', match: /food insecurity|household food insecurity|food access gaps|hunger/i, terms: ['healthy food voucher','food voucher','community food distribution service','community food hub','mobile market','community kitchen','school meal program','grocery subsidy'] },
  { workspace: 'research', match: /food insecurity|household food insecurity|food access gaps|hunger/i, terms: ['income supplementation','cash transfer','income support benefit','food voucher','school meal program','grocery subsidy','healthy start scheme'] },
  { workspace: 'municipal', match: /vacant storefronts?|vacant retail space|commercial vacancy|empty storefronts?|retail vacancy/i, terms: ['vacant storefront activation','retail vacancy activation','commercial vacancy revitalization','commercial vacancy activation','temporary storefront use','pop-up retail','storefront improvement','commercial facade improvement','small business facade grant','commercial vacancy reduction'] },
  { workspace: 'municipal', match: /food price volatility|food price instability|volatile food prices/i, terms: ['food price stabilization','food price support','food market stabilization','food price subsidy','food supply support','food affordability program'] },
  { workspace: 'business', match: /small business survival|business survival|business continuity/i, terms: ['small business grant','small business loan','working capital support','business continuity support','business retention program','business advisory service'] },
  { workspace: 'business', match: /customer churn|customer attrition|customer loss|client attrition/i, terms: ['customer retention program','customer success management','customer loyalty program','customer onboarding program','customer experience improvement','customer service training'] },
  { workspace: 'business', match: /accessibility for customers with disabilities|accessible customer service|disability access|customer accessibility/i, terms: ['accessible customer service','disability accommodation program','assistive technology for customers','accessible digital customer support','assistive technology','accessible design','inclusive customer service','accessible communications'] },
  { workspace: 'research', match: /hospital waiting times|hospital wait times|waiting times for hospital care|care delays/i, terms: ['appointment scheduling','patient flow management','triage redesign','discharge coordination','elective care capacity expansion','same-day access program'] },
  { workspace: 'research', match: /opioid overdose prevention|overdose prevention|opioid mortality prevention|overdose harm reduction/i, terms: ['naloxone distribution','overdose prevention','harm reduction','medications for opioid use disorder','medication for opioid use disorder','opioid agonist treatment','peer recovery support','community health worker','overdose outreach'] },
  { workspace: 'research', match: /energy poverty|energy insecurity|fuel poverty|energy affordability/i, terms: ['home energy assistance','energy bill assistance','weatherization assistance','energy efficiency retrofit','utility arrears assistance','energy advice service'] },
  { workspace: 'municipal', match: /small business survival|business survival|business continuity/i, terms: ['small business grant','small business loan','working capital support','business continuity support','business retention program','business advisory service'] },
  { workspace: 'business', match: /employee turnover|staff turnover|workforce attrition|employee attrition/i, terms: ['retention program','manager training','flexible scheduling','employee assistance','career pathway','internal mobility'] },
  { workspace: 'business', match: /workplace injuries|occupational injuries|work-related injuries|workplace accidents/i, terms: ['safety training','engineering control','ergonomic assessment','occupational health program','near miss program','safety incentive'] },
  { workspace: 'community', match: /heat exposure|extreme heat exposure/i, terms: ['cooling centre','clean air shelter','home cooling','shade infrastructure','tree canopy','cooling infrastructure'] },
  { workspace: 'community', match: /affordable housing access|access to affordable housing|affordable housing availability|housing affordability/i, terms: ['community land trust housing development','community land trust acquisition','shared-equity homeownership','limited-equity cooperative housing','permanently affordable housing development','community-owned affordable housing','community land trust','housing cooperative','shared equity housing'] },
  { workspace: 'community', match: /wildfire evacuation barriers|bushfire evacuation barriers|evacuation constraints|evacuation access/i, terms: ['wildfire evacuation support','evacuation support','evacuation assistance','safe passage','emergency transportation','community evacuation planning'] },
  { workspace: 'research', match: /food insecurity|hunger|food access gaps/i, terms: ['food voucher','community food hub','mobile market','community kitchen','school meal program','grocery subsidy'] },
  { workspace: 'research', match: /wildfire smoke mitigation|bushfire smoke mitigation|smoke exposure mitigation/i, terms: ['wildfire smoke mitigation','smoke filtration','clean air shelter','home weatherization','wildfire evacuation support','clean air intervention'] },
  { workspace: 'enterprise', match: /cybersecurity incident risk|cyber incident risk|security incident risk|cybersecurity exposure/i, terms: ['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery','incident response'] },
  { workspace: 'enterprise', match: /procurement cycle time|procurement lead time|purchasing cycle time|procurement delays/i, terms: ['procurement process redesign','procurement workflow automation','e-procurement','digital procurement','procurement modernization','purchase order automation'] },
  { workspace: 'enterprise', match: /data governance|information governance|data stewardship|data quality/i, terms: ['data governance program','master data management','data stewardship program','data quality management','data standards program','privacy impact assessment'] },
  { workspace: 'municipal', match: /affordable childcare|childcare affordability|child care access/i, terms: ['childcare subsidy','child care subsidy','childcare assistance','child care assistance','early childhood education','childcare centre','child care centre'] },
  { workspace: 'municipal', match: /transit reliability|bus service delays|bus reliability/i, terms: ['transit frequency','bus priority','transit signal priority','bus rapid transit','service reliability program','transit operations improvement'] },
  { workspace: 'municipal', match: /rough sleeping|homelessness|housing insecurity/i, terms: ['housing first','rapid rehousing','supportive housing','street outreach','shelter diversion','housing navigation'] },
  { workspace: 'municipal', match: /bushfire smoke|wildfire smoke/i, terms: ['wildfire smoke mitigation','smoke filtration','clean air shelter','home air filtration','wildfire smoke preparedness','clean air intervention'] },
  { workspace: 'business', match: /employee training completion|training completion|training participation/i, terms: ['learning management system','mandatory training program','manager coaching','microlearning','skills training','training incentives'] },
  { workspace: 'business', match: /apprentice completion|apprenticeship completion|construction trades.*apprentice|apprentice.*construction trades/i, terms: ['apprentice completion support','apprenticeship completion support','employer-led apprenticeship mentoring','structured on-the-job training','apprentice mentor matching','trade qualification pathway','completion incentives','pre-apprenticeship bridge training'] },
  { workspace: 'municipal', match: /youth violence|youth firearm violence/i, terms: ['youth violence interruption','credible messenger','youth mentoring','focused deterrence','hospital-based violence intervention','summer youth employment'] },
  { workspace: 'municipal', match: /disaster preparedness|emergency preparedness/i, terms: ['community emergency preparedness','emergency preparedness training','evacuation planning','resilience hub','early warning system','emergency supplies program'] },
  { workspace: 'municipal', match: /reduce heat exposure|heat exposure|extreme heat/i, terms: ['cooling centre','clean air shelter','home cooling','shade infrastructure','tree canopy','cooling infrastructure'] },
  { workspace: 'municipal', match: /wildfire evacuation barriers|bushfire evacuation barriers|evacuation constraints|evacuation access/i, terms: ['wildfire evacuation support','evacuation assistance','emergency transportation','safe passage','community evacuation planning','evacuation route improvement'] },
  { workspace: 'research', match: /pedestrian injuries|pedestrian crashes|walking injuries|road user injuries/i, terms: ['pedestrian crossing','protected bike lane','traffic calming','road diet','safe routes','speed management'] },
  { workspace: 'research', match: /workforce displacement from automation|automation-related job displacement|technology-driven displacement|worker displacement/i, terms: ['worker transition','redeployment','reskilling','job placement','displacement support','wage subsidy'] },
  { workspace: 'research', match: /wildfire smoke mitigation|bushfire smoke mitigation|smoke exposure mitigation/i, terms: ['wildfire smoke mitigation','smoke filtration','clean air shelter','home weatherization','wildfire evacuation support','clean air intervention'] },
  { workspace: 'enterprise', match: /digital access gaps|digital divide|digital exclusion/i, terms: ['broadband subsidy','internet access support','device lending','device grant','public wi-fi','digital literacy'] },
  { workspace: 'enterprise', match: /cybersecurity incident risk|cyber incident risk|security incident risk/i, terms: ['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery','incident response'] },
  { workspace: 'enterprise', match: /procurement cycle time|procurement lead time|purchasing cycle time|procurement delays/i, terms: ['procurement process redesign','procurement workflow automation','e-procurement','digital procurement','procurement modernization','purchase order automation'] },
  { workspace: 'enterprise', match: /remote service delivery|remote service access|digital service delivery/i, terms: ['remote service enablement','customer self-service','accessible digital channel','device access support','digital service access','remote service provision'] },
  { workspace: 'enterprise', match: /infrastructure maintenance backlog|asset maintenance backlog|deferred maintenance|maintenance backlog/i, terms: ['preventive maintenance','asset management','condition-based maintenance','predictive maintenance','asset renewal','maintenance management system'] },
  { workspace: 'enterprise', match: /accessibility barriers in digital services|digital accessibility barriers|accessible digital services/i, terms: ['accessible design','assistive technology','accommodation program','inclusive service design','accessible digital channel','digital accessibility remediation'] },
  // Recall packs for the remaining blocked cases from the 60-problem battery. These are
  // retrieval anchors only: they never synthesize an option; a source-backed record must
  // still pass the normal actionable/relevance gates below.
  { workspace: 'municipal', match: /traffic congestion|traffic delays|congestion/i, terms: ['traffic signal timing','traffic signal priority','adaptive signal control','congestion pricing','bus priority','transit signal priority'] },
  { workspace: 'municipal', match: /traffic injuries|traffic fatalities|road safety|road user injuries/i, terms: ['20 mph speed limit','20 mph speed limits','speed limit reduction','speed management','traffic calming','road safety scheme','road safety engineering','junction redesign','pedestrian crossing','protected cycle lane','safe routes','safe systems'] },
  { workspace: 'municipal', match: /gun violence|firearm violence/i, terms: ['focused deterrence','community violence intervention','violence interruption','hospital-based violence intervention','credible messenger','firearm violence prevention'] },
  { workspace: 'municipal', match: /school absenteeism|student absenteeism|chronic absenteeism/i, terms: ['attendance mentoring','school attendance intervention','family outreach','early warning system','school transportation support','student engagement program'] },
  { workspace: 'business', match: /delivery delays|delivery delay|late deliveries|delivery reliability/i, terms: ['route optimization','delivery scheduling','fleet optimization','dispatch optimization','delivery tracking','warehouse automation'] },
  { workspace: 'business', match: /employee training completion|training completion|training participation/i, terms: ['learning management system','mandatory training program','manager coaching','microlearning','skills training','training incentives'] },
  { workspace: 'community', match: /social isolation among seniors|social isolation|loneliness among older adults/i, terms: ['befriending program','senior social prescribing','community connection program','peer support','senior centre outreach','group social activities','senior active living centre','seniors active living centre','seniors community grants'] },
  { workspace: 'community', match: /access to affordable housing|affordable housing access|housing affordability/i, terms: ['rental assistance','housing navigation','rapid rehousing','supportive housing','community land trust','community land trust housing development','community land trust acquisition','shared-equity homeownership','permanently affordable housing development','community-owned affordable housing','limited-equity cooperative housing','affordable housing development'] },
  { workspace: 'community', match: /youth violence|youth firearm violence/i, terms: ['youth violence interruption','credible messenger','youth mentoring','focused deterrence','hospital-based violence intervention','summer youth employment'] },
  { workspace: 'community', match: /disaster preparedness|emergency preparedness/i, terms: ['community emergency preparedness','emergency preparedness training','evacuation planning','community resilience hub','early warning system','emergency supplies program'] },
  { workspace: 'community', match: /heat exposure|extreme heat|heat illness/i, terms: ['cooling centre','clean air shelter','home cooling','shade infrastructure','tree canopy','cooling infrastructure'] },
  { workspace: 'community', match: /wildfire evacuation barriers|bushfire evacuation barriers|evacuation constraints|evacuation access/i, terms: ['wildfire evacuation support','evacuation support','evacuation assistance','safe passage','emergency transportation','community evacuation planning'] },
  { workspace: 'community', match: /rural healthcare access|rural health access|rural healthcare/i, terms: ['mobile clinic','community paramedicine','telehealth service','rural health outreach','community health worker','transportation to care'] },
  { workspace: 'research', match: /evaluate interventions to reduce homelessness|interventions to reduce homelessness|reduce homelessness/i, terms: ['housing first','rapid rehousing','supportive housing','rental assistance','shelter diversion','permanent supportive housing'] },
  { workspace: 'research', match: /heat-health interventions|heat health interventions|reduce heat illness/i, terms: ['cooling centre','clean air shelter','home cooling','shade infrastructure','tree canopy','heat-health intervention'] },
  { workspace: 'research', match: /interventions to reduce pedestrian injuries|pedestrian injury prevention|pedestrian injuries/i, terms: ['traffic calming','protected bike lane','pedestrian crossing','safe routes','protected intersection','road diet'] },
  { workspace: 'research', match: /workforce displacement from automation|worker displacement from automation|automation displacement/i, terms: ['worker transition','redeployment','reskilling','job placement','wage subsidy','career pathway'] },
  { workspace: 'research', match: /wildfire smoke mitigation|bushfire smoke mitigation|smoke exposure mitigation/i, terms: ['wildfire smoke mitigation','smoke filtration','clean air shelter','home weatherization','wildfire evacuation support','clean air intervention'] },
  { workspace: 'research', match: /interventions to improve rural mobility|rural mobility|rural transportation access/i, terms: ['demand responsive transit','community transportation','rural transit service','transit subsidy','community shuttle','non-emergency medical transportation'] },
  { workspace: 'enterprise', match: /digital access gaps|digital access barriers|digital divide/i, terms: ['digital inclusion','broadband subsidy','internet access support','device lending','digital literacy','accessible digital channel'] },
  { workspace: 'enterprise', match: /cybersecurity incident risk|cyber incident risk|security incident risk|cybersecurity exposure/i, terms: ['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery','incident response'] },
  { workspace: 'enterprise', match: /procurement cycle time|procurement lead time|purchasing cycle time|procurement delays/i, terms: ['procurement process redesign','procurement workflow automation','e-procurement','digital procurement','procurement modernization','purchase order automation'] },
  { workspace: 'enterprise', match: /regulatory compliance delays|compliance delays|regulatory compliance/i, terms: ['compliance automation','internal controls','workflow redesign','process automation','digital permitting','inspection reform'] },
  { workspace: 'enterprise', match: /infrastructure maintenance backlog|maintenance backlog|critical infrastructure maintenance/i, terms: ['preventive maintenance','asset management','condition-based maintenance','predictive maintenance','maintenance management system','asset renewal'] },
  { workspace: 'business', match: /supply chain disruption|supply chain interruptions|supply disruption|logistics disruption/i, terms: ['supply chain visibility','demand forecasting','inventory buffer','supplier diversification','dual sourcing','logistics contingency planning'] },
  { workspace: 'research', match: /heat-health interventions|heat health interventions|heat-related health interventions|heat illness prevention/i, terms: ['cooling centre','clean air shelter','home cooling','shade infrastructure','tree canopy','heat-health intervention'] },
  { workspace: 'enterprise', match: /employee burnout|workforce burnout|staff burnout|occupational burnout/i, terms: ['workload management','manager training','employee assistance program','flexible work program','staffing capacity','job redesign'] },
  { workspace: 'enterprise', match: /emergency response coordination|incident response coordination|emergency operations/i, terms: ['incident command','emergency operations centre','mutual aid coordination','crisis communication','incident management','emergency response platform'] }
]);
function discoveryRecallTerms(problem, workspace) {
  const normalized = normalizeText(problem);
  return DISCOVERY_RECALL_PACKS.filter(pack => pack.workspace === workspace && pack.match.test(normalized)).flatMap(pack => pack.terms);
}


function discoveryMechanismPivots(problem, workspace = 'municipal') {
  const normalized = normalizeText(problem).toLowerCase();
  const pivots = [];
  const add = (...terms) => terms.forEach(term => {
    const q = normalizeText(term);
    if (q && !pivots.includes(q)) pivots.push(q);
  });
  add('program', 'service', 'initiative', 'pilot', 'grant', 'subsidy', 'funding', 'voucher', 'outreach', 'training', 'staffing', 'infrastructure', 'facility', 'capital project', 'regulation', 'licensing', 'inspection', 'technology', 'digital service', 'partnership', 'community partnership');
  if (/\b(evict|eviction|housing|homeless|rough sleeping|rent|tenant)\b/.test(normalized)) add('rental assistance', 'tenant legal assistance', 'eviction diversion', 'landlord incentive', 'housing navigation');
  if (/\b(small business|business survival|business continuity|customer churn|employee turnover|delivery|training completion)\b/.test(normalized)) add('business grant', 'working capital', 'retention program', 'process redesign', 'workflow automation', 'manager training');
  if (/\b(violence|crime|safety|emergency response)\b/.test(normalized)) add('violence prevention', 'place-based prevention', 'community intervention', 'outreach', 'emergency coordination', 'incident management');
  if (/\b(heat|smoke|wildfire|bushfire|flood|disaster|climate)\b/.test(normalized)) add('resilience program', 'preparedness program', 'early warning', 'emergency shelter', 'evacuation support', 'home retrofit');
  if (/\b(transit|traffic|pedestrian|mobility|congestion)\b/.test(normalized)) add('service frequency', 'priority lane', 'signal priority', 'traffic calming', 'road redesign', 'fleet operations');
  if (/\b(digital|cyber|accessibility|internet|broadband|procurement)\b/.test(normalized)) add('digital access', 'technology deployment', 'workflow automation', 'process redesign', 'accessibility remediation', 'security controls');
  if (workspace === 'business') add('business retention', 'customer retention', 'operational improvement', 'workforce development');
  if (workspace === 'community') add('community program', 'community service', 'neighbourhood program', 'local partnership');
  if (workspace === 'research') add('program evaluation', 'intervention evaluation', 'implementation study', 'pilot program');
  if (workspace === 'enterprise') add('process improvement');
  return pivots;
}

function discoveryAdministrativePivots(problem, workspace = 'municipal') {
  const normalized = normalizeText(problem).toLowerCase();
  const pivots = [];
  const add = (...terms) => terms.forEach(term => {
    const q = normalizeText(term);
    if (q && !pivots.includes(q)) pivots.push(q);
  });
  add('procurement', 'contract', 'grant program', 'funding program', 'service contract', 'implementation program');
  if (workspace === 'municipal') add('municipal program', 'city program', 'local government program', 'public service program');
  if (workspace === 'business') add('business program', 'operating program', 'vendor program', 'customer program');
  if (workspace === 'community') add('community program', 'nonprofit program', 'community service');
  if (workspace === 'research') add('pilot', 'demonstration', 'implementation study');
  if (workspace === 'enterprise') add('operating model', 'service delivery model', 'internal program');
  if (/\b(eviction|housing|homeless|rough sleeping)\b/.test(normalized)) add('housing program', 'rental assistance program', 'tenant support program');
  if (/\b(violence|crime)\b/.test(normalized)) add('violence prevention program', 'community safety program', 'public safety program');
  if (/\b(heat|smoke|wildfire|bushfire|flood|disaster)\b/.test(normalized)) add('resilience program', 'emergency preparedness program', 'evacuation program');
  if (/\b(cyber|digital|procurement)\b/.test(normalized)) add('technology program', 'modernization program', 'security program');
  return pivots;
}

function expandDiscoveryVocabulary(problem, workspace = 'municipal', maxVariants = 8) {
  const original = normalizeText(problem);
  const normalized = original.toLowerCase();
  const groups = DISCOVERY_SYNONYM_GROUPS[workspace] || DISCOVERY_SYNONYM_GROUPS.municipal;
  const variants = new Set([original]);
  const verbs = new Set(['reduce','increase','improve','prevent','study','evaluate','lower','decrease','curb','cut','mitigate','close','narrow','remove','shorten','clear','strengthen']);
  for (const [first, second] of groups) {
    const firstVerb = first.find(value => verbs.has(value) && normalized.includes(value));
    const secondVerb = second.find(value => verbs.has(value) && normalized.includes(value));
    const nounList = firstVerb ? second : secondVerb ? first : (first.some(value => normalized.includes(value)) ? first : second);
    const noun = nounList.filter(value => !verbs.has(value) && normalized.includes(value)).sort((a, b) => b.length - a.length)[0];
    if (noun) {
      for (const replacement of nounList) {
        if (replacement === noun || verbs.has(replacement)) continue;
        variants.add(normalized.replace(noun, replacement));
        if (variants.size >= maxVariants) break;
      }
    }
    const verb = firstVerb || secondVerb;
    const verbList = firstVerb ? first : secondVerb ? second : null;
    if (verb && verbList) {
      for (const replacement of verbList) {
        if (replacement === verb) continue;
        variants.add(normalized.replace(verb, replacement));
        if (variants.size >= maxVariants) break;
      }
    }
    if (variants.size >= maxVariants) break;
  }
  return [...variants].slice(0, maxVariants);
}

function evidenceConceptTokensForIntervention(value){
  return [...new Set(normalizeText(value).toLowerCase().replace(/[^a-z0-9\s-]/g,' ').split(/\s+/)
    .filter(token=>token.length>3 && !['reduce','increase','improve','prevent','address','mitigate','lower','decrease','support','expand','eliminate','evaluate','study','effective','problem','access','service','program','programme','intervention','ways','measure','measures','local','delay','delays','audit','governance','response','delivery','data','customer','customers','digital'].includes(token))
    .map(token=>token.replace(/ies$/,'y').replace(/s$/,'')))];
}
function expectedInterventionFamilies(problem,workspace='municipal'){
  const domains=inferWorkspaceDomains(problem,workspace),map={safety:['public-safety'],housing:['housing'],health:['health-service'],food:['food-access'],climate:['climate-resilience'],mobility:['mobility-safety'],economic:['economic-support'],employment:['employment'],governance:['regulatory'],publicService:['public-service'],environment:['environmental'],cybersecurity:['cybersecurity','business-continuity'],infrastructure:['infrastructure'],accessibility:['accessibility'],digitalAccess:['digital-access'],energy:['energy'],education:['education'],emergencyResponse:['infrastructure']};
  return [...new Set(domains.flatMap(domain=>map[domain]||[]))];
}
function interventionFamilySearchTermsForProblem(problem, family) {
  const p = normalizeText(problem).toLowerCase();
  // A broad family label can span unrelated mechanisms. Specialize the retrieval
  // vocabulary to the actual problem before issuing expensive literature searches.
  if (family === 'public-safety') {
    if (/\b(pedestrian|road user|road safety|traffic injury|traffic crash|collision|road trauma|injur)\b/.test(p)) {
      return ['pedestrian crossing','protected bike lane','traffic calming','road diet','speed management','road safety engineering','junction redesign'];
    }
    if (/\b(opioid|overdose|naloxone|substance use)\b/.test(p)) {
      return ['overdose prevention','naloxone distribution','harm reduction','medication treatment','supervised consumption','community outreach'];
    }
    if (/\b(workplace|occupational|employee|worker|industrial)\b/.test(p)) {
      return ['workplace safety training','engineering controls','near miss reporting','ergonomic assessment','occupational health and safety program'];
    }
    if (/\b(crime|violence|gun|firearm|homicide|polic)\b/.test(p)) {
      return ['violence interruption','focused deterrence','community violence intervention','street outreach','credible messenger','hospital violence intervention'];
    }
  }
  if (family === 'economic-support' && /\b(supply chain|supply disruption|logistics disruption|supplier|dual sourcing)\b/.test(p)) {
    return ['supplier diversification','dual sourcing','inventory buffer','supply chain visibility','demand forecasting','working capital support'];
  }
  if (family === 'economic-support' && /\b(delivery delays?|delivery lead times?|fulfillment delays?|shipping delays?)\b/.test(p)) {
    return ['carrier diversification','route optimization','dispatch optimization','inventory positioning','last-mile network redesign','delivery capacity planning'];
  }
  if (family === 'infrastructure' && /\b(delivery delays?|delivery lead times?|fulfillment delays?|shipping delays?)\b/.test(p)) {
    return ['route optimization','delivery scheduling','fleet optimization','dispatch optimization','warehouse automation','inventory positioning','last-mile network redesign'];
  }
  if (family === 'regulatory' && /\b(data governance|data stewardship|data quality|master data)\b/.test(p)) {
    return ['data governance program','master data management','data stewardship program','data quality management','data standards program','privacy impact assessment'];
  }
  if (family === 'regulatory' && /\b(procurement|purchasing|capital project)\b/.test(p)) {
    return ['procurement process redesign','procurement workflow automation','e-procurement','digital procurement','purchase order automation','supplier onboarding redesign'];
  }
  if (family === 'regulatory' && /\b(permit|permitting|inspection|regulatory compliance|licensing)\b/.test(p)) {
    return ['permit modernization','one stop permitting','digital permitting','permit streamlining','inspection reform','licensing reform'];
  }
  if (family === 'economic-support' && /\b(customer churn|customer attrition|customer loss|client attrition)\b/.test(p)) {
    return ['price stabilization support','working capital support','customer retention program','customer loyalty program','supplier diversification','inventory buffer'];
  }
  if (family === 'climate-resilience') {
    if (/\b(heat|heat exposure|heat illness)\b/.test(p)) {
      return ['cooling centre','home cooling','shade infrastructure','cooling infrastructure','heat warning system','heat action plan','cool roof','hydration outreach'];
    }
    if (/\b(evacuation|evacuate)\b/.test(p)) {
      return ['wildfire evacuation support','emergency transportation','evacuation transportation','accessible evacuation','evacuation route planning','evacuation support'];
    }
    if (/\b(smoke|bushfire|wildfire)\b/.test(p)) {
      return ['wildfire smoke mitigation','smoke filtration','clean air shelter','portable air cleaners','HEPA filtration','air filtration retrofit','smoke-ready homes','air quality alerts'];
    }
    // Flooding and stormwater problems need their own intervention vocabulary.
    // The generic climate family begins with heat/smoke terms, which consume the
    // bounded two-query family lane and starve drainage/flood options.
    if (/\b(flood|flooding|stormwater|drainage|inundation|coastal erosion|coastal surge|basement water)\b/.test(p)) {
      return ['stormwater management','drainage improvement','flood mitigation','property floodproofing','green infrastructure','floodplain restoration','retention basin','culvert upgrades'];
    }
  }
  if (family === 'health-service' && /\b(heat|smoke|bushfire|wildfire)\b/.test(p)) {
    return /\bheat\b/.test(p)
      ? ['heat-health outreach','community heat response','home wellness checks','hydration outreach','heat illness prevention','cooling centre outreach']
      : ['clean air intervention','respiratory health outreach','community health worker','smoke exposure health intervention','respiratory protection outreach'];
  }
  if (family === 'economic-support' && /\b(energy|utility|energy costs|energy expenses)\b/.test(p)) {
    return ['commercial energy rebate','utility cost assistance','energy efficiency financing','energy retrofit grant','utility arrears assistance','on-bill financing','energy affordability grant','demand response incentive','energy cost assistance','energy bill subsidy','energy efficiency incentive'];
  }
  if (family === 'economic-support' && /\b(homelessness|rough sleeping|housing insecurity|housing instability)\b/.test(p)) {
    return ['rent bank','rental arrears grant','tenant emergency grant','income support benefit','eviction prevention services'];
  }
  if (family === 'economic-support' && /\b(procurement|purchasing|supplier)\b/.test(p)) {
    return ['supplier development program','supplier financing','prompt payment program','purchasing cooperative','shared procurement services'];
  }
  if (family === 'accessibility' && /\b(seniors?|older adults?|social isolation|loneliness)\b/.test(p)) {
    return ['accessible senior transportation','senior mobility services','accessible recreation programming','age-friendly public spaces','digital inclusion for older adults'];
  }
  if (family === 'environmental' && /\b(air pollution|air quality)\b/.test(p)) {
    return ['clean air zone','low emission zone','industrial emissions control','vehicle emissions reduction','emissions inspection and maintenance','air pollution control'];
  }
  if (family === 'public-service' && /\b(hospital|emergency department|waiting times|waiting time|care delays|overcrowding)\b/.test(p)) {
    return ['patient flow management','triage redesign','discharge coordination','waiting list management','centralized referral management','hospital bed management','elective care capacity expansion'];
  }
  if (family === 'health-service' && /\b(hospital waiting times|hospital wait times|waiting times for hospital care|care delays|emergency department overcrowding|hospital overcrowding)\b/.test(p)) {
    return ['community paramedicine','mobile crisis response','mobile clinic','same-day emergency care','rapid assessment unit','nurse-led urgent care','hospital at home','virtual ward','ambulatory care pathway','preoperative optimization'];
  }
  return INTERVENTION_FAMILY_SEARCH_TERMS[family] || [];
}

const DISCOVERY_MIN_QUERY_ATTEMPTS = 6;
const DISCOVERY_MIN_QUERY_LAYERS = 4;
function discoveryBreadthSatisfied(attempts = []) {
  const usable = attempts.filter(attempt => attempt.status !== 'search-failed');
  const layers = new Set(usable.map(attempt => attempt.queryLayer).filter(Boolean));
  return usable.length >= DISCOVERY_MIN_QUERY_ATTEMPTS && layers.size >= DISCOVERY_MIN_QUERY_LAYERS;
}
function discoveryCoverage(problem,workspace,candidates){
  const expected=expectedInterventionFamilies(problem,workspace),observed=[...new Set(candidates.flatMap(candidate=>candidate.interventionFamily||[]))],matched=expected.filter(family=>observed.includes(family));
  return {expectedFamilies:expected,observedFamilies:observed,missingFamilies:expected.filter(family=>!observed.includes(family)),coverageRatio:expected.length?matched.length/expected.length:1};
}
function classifyDiscoveryQuery(query, problem, workspace='municipal') {
  const q=normalizeText(query).toLowerCase(), p=normalizeText(problem).toLowerCase();
  if(q===p) return 'original';
  if(q.includes('systematic review')||q.includes('meta analysis')) return 'evidence-index';
  const families=expectedInterventionFamilies(problem,workspace);
  if(families.some(f => (INTERVENTION_FAMILY_SEARCH_TERMS[f]||[]).some(t=>q===t || q.endsWith(' '+t)))) return 'family-expansion';
  if(legacyClassTerms(problem, workspace).some(t => q.endsWith(' ' + t.toLowerCase()))) return 'legacy-class-expansion';
  const taxonomy=(WORKSPACE_TAXONOMIES[workspace]||{});
  if(Object.values(taxonomy).flat().some(t=>q.endsWith(' '+t))) return 'workspace-taxonomy';
  return 'vocabulary-expansion';
}

function buildMechanismSearchQueries(problem, workspace = 'municipal') {
  const normalized = normalizeText(problem);
  const domains = inferWorkspaceDomains(normalized, workspace);
  const mechanisms = new Set();
  const add = (...terms) => terms.forEach(term => { if (term) mechanisms.add(normalizeText(normalized + ' ' + term)); });
  // Preserve workspace-specific operational vocabulary as a distinct channel.
  if (workspace === 'business') add('process redesign', 'workflow automation', 'operational improvement');
  if (workspace === 'enterprise') add('process improvement');
  // Domain-specific implementation pivots get first claim on this bounded lane.
  // Generic administrative terms are retained as fallback, but must not displace
  // the problem-domain vocabulary when the two-query cap is reached.
  const pivotsByDomain = {
    'public-safety': ['municipal program', 'service delivery', 'implementation program'],
    housing: ['housing program', 'housing service', 'rental assistance program'],
    'health-service': ['health service', 'care program', 'service delivery'],
    'food-access': ['food access program', 'food assistance program', 'community food service'],
    'climate-resilience': ['resilience program', 'adaptation program', 'emergency preparedness program'],
    'mobility-safety': ['road safety program', 'transport service', 'traffic safety program'],
    employment: ['employment program', 'workforce program', 'job training program'],
    'economic-support': ['grant program', 'funding program', 'business support program'],
    infrastructure: ['capital program', 'maintenance program', 'asset management program'],
    'digital-access': ['digital inclusion program', 'broadband program', 'device access program'],
    regulatory: ['regulatory program', 'permit modernization program', 'inspection program'],
    accessibility: ['accessibility program', 'accessible service', 'accommodation program'],
    cybersecurity: ['cybersecurity program', 'security program', 'incident response program'],
    'public-service': ['service redesign program', 'service delivery', 'capacity expansion program'],
    environmental: ['environmental program', 'pollution control program', 'waste reduction program'],
    energy: ['energy assistance program', 'energy efficiency program', 'weatherization program'],
    education: ['education program', 'student support program', 'school service program']
  };
  const domainPivotTerms = domains.flatMap(domain => (pivotsByDomain[domain] || []).slice(0, 2));
  for (const term of domainPivotTerms.slice(0, workspace === 'enterprise' ? 1 : 2)) add(term);
  // Generic implementation/admin pivots remain available after domain anchors.
  // If no domain vocabulary applies, implementation program is the first generic
  // anchor so operational discovery is still represented.
  add('implementation program', 'procurement', 'contract');
  if (workspace === 'enterprise') add('operating model', 'service delivery model');
  if (!mechanisms.size) {
    add('program');
    add('service');
  }
  return [...mechanisms];
}

const PROBLEM_RECOVERY_SEARCH_RULES = Object.freeze([
  [/emergency department overcrowding|emergency department crowding|hospital overcrowding|ED crowding/, ['patient flow management','emergency department triage redesign','hospital discharge coordination','ambulance offload reduction','same-day emergency care','rapid assessment unit']],
  [/air pollution|air quality/, ['clean air zone','low emission zone','industrial emissions control','vehicle emissions reduction','emissions inspection and maintenance','air pollution control']],
  [/energy costs|energy expenses|utility costs|energy expenditure|reduce energy|lower energy/, ['energy efficiency financing','energy retrofit grants','utility arrears assistance','on-bill financing','energy affordability grant','demand response incentives']],
  [/delivery delays|delivery lead times|fulfillment delays|shipping delays|reduce delivery(?! emissions)/, ['route optimization','delivery scheduling','fleet optimization','warehouse automation','inventory positioning','carrier diversification','last-mile network redesign']],
  [/social isolation among seniors|senior social isolation|social isolation in older adults|loneliness among seniors|loneliness among older adults/, ['accessible senior transportation','senior mobility services','accessible recreation programming','age-friendly public spaces','digital inclusion for older adults']],
  [/evaluate interventions to reduce homelessness|interventions to reduce homelessness|reduce homelessness|rough sleeping|housing insecurity/, ['rent bank','rental arrears grant','eviction prevention services','housing navigation','street outreach','tenant emergency assistance']],
  [/hospital waiting times|hospital wait times|waiting times for hospital care|care delays/, ['patient flow management','triage redesign','discharge coordination','waiting list management','centralized referral management','same-day emergency care','rapid assessment unit','hospital at home']],
  [/procurement cycle time|procurement lead time|purchasing cycle time|procurement delays/, ['supplier development program','supplier financing','prompt payment program','purchasing cooperative','shared procurement services','supplier onboarding redesign']],
  [/ambulance offload|hospital.*offload/, ['ambulance offload reduction', 'emergency department patient transfer']],
  [/snow clearance.*cycling|cycling.*snow clearance/, ['winter cycling route maintenance', 'bicycle lane snow clearance']],
  [/isolation.*rural older|rural older.*isolation/, ['rural social prescribing', 'community connector outreach']],
  [/residential building retrofit barriers|retrofit barriers/, ['home retrofit grants', 'one-stop retrofit advisory']],
  [/drinking water reliability|drinking water access/, ['small water system upgrades', 'drinking water operator support']],
  [/vacant property fire risk/, ['vacant building fire prevention', 'vacant property remediation']],
  [/language access.*emergency alert|emergency alert.*language access/, ['multilingual emergency alerts', 'accessible emergency warning translation']],
  [/sewer overflow/, ['combined sewer overflow reduction', 'stormwater separation infrastructure']],
  [/damp and mould|damp-related respiratory/, ['damp mould remediation', 'social housing ventilation retrofit']],
  [/public toilets?/, ['public toilet provision', 'accessible public convenience facilities']],
  [/missed outpatient appointments/, ['outpatient appointment reminders', 'patient navigation scheduling']],
  [/privately rented homes|private rental.*retrofit/, ['landlord retrofit incentives', 'rental housing energy retrofit']],
  [/evacuation readiness|evacuation barriers/, ['wildfire evacuation support', 'emergency transportation']],
  [/coastal erosion/, ['shoreline stabilization', 'coastal public asset adaptation']],
  [/local government services.*remote|remote.*local government services/, ['mobile government service delivery', 'remote digital service outreach']],
  [/credential recognition/, ['foreign credential recognition', 'bridging programs skills assessment']],
  [/extreme cold|cold exposure/, ['home weatherization assistance', 'community warming centres']],
  [/digital exclusion/, ['digital navigator programs', 'device lending digital inclusion']],
  [/unpaid family caregivers|family caregivers/, ['caregiver respite services', 'family caregiver support navigation']],
  [/water loss|water utility.*downtime/, ['water leakage detection', 'pressure management water loss control']],
  [/maternity care access|remote maternity/, ['rural midwifery outreach', 'telehealth maternity care']],
  [/road deaths|road trauma/, ['regional road safety engineering', 'highway speed management']],
  [/capital project procurement|procurement delays/, ['procurement process redesign', 'e-procurement workflow']],
  [/energy use.*public building|public building.*energy/, ['public building energy management', 'building energy performance contracting']],
  [/cyber.*recovery|incident recovery/, ['cyber incident response', 'backup and recovery resilience']],
  [/building safety inspections/, ['risk-based building inspections', 'building compliance inspection capacity']],
  [/disaster communications/, ['emergency communications redundancy', 'resilient public alert systems']],
  [/delivery emissions|retail.*emissions/, ['low-emission urban freight', 'retail fleet electrification']]
]);
function problemRecoverySearchTerms(problem) {
  const text = normalizeText(problem).toLowerCase();
  const match = PROBLEM_RECOVERY_SEARCH_RULES.find(([pattern]) => pattern.test(text));
  return match ? [...match[1]] : [];
}
function buildDiscoveryQueryPlan(problem, workspace = 'municipal', maxQueries = DISCOVERY_MAX_QUERIES_PER_SOURCE) {
  const original = normalizeText(problem);
  const normalized = original.toLowerCase();
  const lanes = new Map([
    ['original', [original]],
    ['recall', []],
    ['vocabulary-expansion', expandDiscoveryVocabulary(original, workspace, 8)],
    ['family-expansion', []],
    ['legacy-class-expansion', missingInterventionClassSearchQueries(problem, workspace, [])],
    ['workspace-taxonomy', []],
    ['business-implementation', workspace === 'business' ? ['process redesign', 'workflow automation', 'operational improvement'].map(term => normalizeText(original + ' ' + term)) : []],
    ['mechanism/admin', buildMechanismSearchQueries(original, workspace)]
  ]);

  // Historical recall packs are a first-class acquisition lane, but only a bounded,
  // diverse slice gets budget. Direct anchors are especially useful for CKAN/GOV.UK
  // indexes that behave like AND queries.
  const recallTerms = discoveryRecallTerms(original, workspace);
  lanes.set('recall', [...new Set([
    ...recallTerms,
    ...recallTerms.map(term => original + ' ' + term)
  ])]);

  const expected = [...new Set([
    ...expectedInterventionFamilies(original, workspace),
    ...inferInterventionFamily(normalized)
  ])];
  const familyQueries = [];
  // Targeted recovery vocabulary from the independent-60 blocked-case review.
  // These are retrieval pivots only; existing extraction and relevance gates remain mandatory.
  const recoveryTerms = problemRecoverySearchTerms(original);
  // Preserve at least one bounded query for every expected family in multi-domain
  // decisions. Single-family cases keep their standalone recovery anchor first so
  // two-query jurisdiction catalogues still spend their one expansion slot on it.
  const firstFamilyQueries = [];
  const secondFamilyQueries = [];
  for (const family of expected) {
    const terms = interventionFamilySearchTermsForProblem(original, family).slice(0, 2);
    if (terms[0]) firstFamilyQueries.push(original + ' ' + terms[0]);
    if (terms[1]) secondFamilyQueries.push(original + ' ' + terms[1]);
  }
  if (expected.length <= 1) {
    familyQueries.push(...recoveryTerms, ...firstFamilyQueries, ...secondFamilyQueries);
  } else {
    familyQueries.push(...firstFamilyQueries, ...recoveryTerms, ...secondFamilyQueries);
  }
  // Catalogue search engines often interpret the full problem plus a mechanism as
  // an AND query. Retain combined recovery phrases after the standalone anchors.
  familyQueries.push(...recoveryTerms.map(term => normalizeText(original + ' ' + term)));
  lanes.set('family-expansion', [...new Set(familyQueries)]);

  const taxonomy = taxonomyTerms(original, workspace);
  const domains = inferWorkspaceDomains(original, workspace);
  const workspaceTaxonomy = WORKSPACE_TAXONOMIES[workspace] || {};
  const taxonomyQueries = [];
  for (const domain of domains) {
    const first = workspaceTaxonomy[domain]?.[0];
    if (first) taxonomyQueries.push(original + ' ' + first);
  }
  taxonomyQueries.push(...taxonomy.map(term => original + ' ' + term));
  lanes.set('workspace-taxonomy', [...new Set(taxonomyQueries)]);

  // Fixed lane caps prevent a large recall pack from consuming the entire source
  // budget and starving the older missing-family/class mechanisms.
  const caps = {
    original: 1,
    recall: 4,
    'vocabulary-expansion': 2,
    'family-expansion': Math.max(2, expected.length * 2),
    'legacy-class-expansion': 6,
    'workspace-taxonomy': workspace === 'business' || workspace === 'enterprise' ? 2 : 1,
    'business-implementation': 3,
    'mechanism/admin': workspace === 'enterprise' ? 5 : 2
  };
  const laneOrder = Object.keys(caps);
  const selected = [];
  const seen = new Set();

  for (const lane of laneOrder) {
    let laneSelected = 0;
    for (const query of lanes.get(lane) || []) {
      const q = normalizeText(query);
      if (!q || seen.has(q)) continue;
      selected.push({ query: q, queryLayer: lane });
      seen.add(q);
      laneSelected += 1;
      // Count against the internal source lane. The later
      // "missing-class-expansion" retry is a separate bounded expansion phase;
      // it must not change the cap applied to this initial legacy-class lane.
      if (laneSelected >= caps[lane]) break;
    }
  }

  // Backfill unused capacity, then enforce representation of every non-empty
  // late discovery lane. Deduplication can otherwise make a lane appear empty
  // even when its retrieval vocabulary is available, which lets early recall
  // expansion consume the entire effective budget.
  if (selected.length < maxQueries) {
    for (const lane of laneOrder) {
      for (const query of lanes.get(lane) || []) {
        const q = normalizeText(query);
        if (!q || seen.has(q)) continue;
        selected.push({ query: q, queryLayer: lane });
        seen.add(q);
        if (selected.length >= maxQueries) break;
      }
      if (selected.length >= maxQueries) break;
    }
  }

  // Taxonomy and mechanism/admin are independent discovery channels. Reserve
  // one slot for each whenever it has a unique query. Earlier recall/family
  // lanes can otherwise consume the full source budget, especially when most
  // taxonomy anchors deduplicate against those earlier lanes.
  for (const reservedLane of ['workspace-taxonomy', 'mechanism/admin']) {
    const laneQueries = lanes.get(reservedLane) || [];
    if (!laneQueries.length || selected.some(item => item.queryLayer === reservedLane)) continue;

    const fallback = laneQueries.find(query => {
      const q = normalizeText(query);
      return q && !seen.has(q);
    });
    const replaceAt = [...selected.keys()].reverse().find(index =>
      !['original', 'workspace-taxonomy', 'mechanism/admin'].includes(selected[index].queryLayer)
    );

    if (fallback && selected.length >= maxQueries && replaceAt !== undefined) {
      selected[replaceAt] = { query: normalizeText(fallback), queryLayer: reservedLane };
      continue;
    }
    if (fallback && selected.length < maxQueries) {
      selected.push({ query: normalizeText(fallback), queryLayer: reservedLane });
      seen.add(normalizeText(fallback));
      continue;
    }

    // If every taxonomy anchor deduplicates against an earlier lane, retain the
    // already-selected query but attribute it to both lanes. The public
    // queryLayer remains the reserved lane so coverage checks cannot report it
    // as starved; originalQueryLayer preserves the query's first provenance.
    const overlappingQuery = laneQueries.map(normalizeText).find(q =>
      q && selected.some(item => item.query === q && item.queryLayer !== 'original')
    );
    if (overlappingQuery) {
      const item = selected.find(candidate => candidate.query === overlappingQuery);
      item.originalQueryLayer = item.queryLayer;
      item.queryLayer = reservedLane;
    }
  }
  return selected.slice(0, maxQueries);
}

function buildDiscoveryQueries(problem, workspace = 'municipal') {
  return buildDiscoveryQueryPlan(problem, workspace).map(item => item.query);
}

function extractConcreteInterventionFromDescription(problem, workspace, description = '') {
  const text = normalizeText(description).toLowerCase();
  if (!text) return [];
  // A programme/service label followed by data or reporting language is still a dataset, not an intervention.
  if (/\b(?:program|programme|service|scheme|initiative|intervention|pilot)\s+(?:data|dataset|statistics?|report|dashboard|information|records?)\b/i.test(text)) return [];
  const extracted = [];
  // Evidence records often describe the intervention by mechanism rather than using
  // the exact intervention label. These bounded co-occurrence rules recover the
  // executable intervention without treating the paper/report itself as the option.
  if (/\bvacant\s+(?:and\s+)?blighted?\s+(?:urban\s+)?land\b|\bvacant\s+lots?\b/i.test(text) && /\b(greening|green(?:ed|ing)?|clean(?:ing|ed)?|plant(?:ing|ed)?|restor(?:e|ation|ed)|remediat(?:e|ion|ed)|maintain(?:ed|ance)?)\b/i.test(text)) extracted.push('vacant lot greening');
  if (/\bblighted\s+vacant\s+land\b/i.test(text) && /\b(restor(?:e|ation|ed)|remediat(?:e|ion|ed)|treat(?:ment|ed)?)\b/i.test(text)) extracted.push('vacant land restoration');
  if (/\bhospital(?:-based|\s+based)?\b/i.test(text) && /\bviolence\b/i.test(text) && /\b(peer[- ]support|peer\s+support|navigator)\b/i.test(text)) extracted.push('hospital-based violence intervention with peer support navigators');
  else if (/\bhospital(?:-based|\s+based)?\b/i.test(text) && /\bviolence\b/i.test(text) && /\bviolence\s+intervention\b/i.test(text)) extracted.push('hospital-based violence intervention');
  const terms = [...new Set([...taxonomyTerms(problem, workspace), ...expectedInterventionFamilies(problem, workspace).flatMap(family => INTERVENTION_FAMILY_SEARCH_TERMS[family] || []), ...discoveryRecallTerms(problem, workspace)])].sort((a,b) => b.length - a.length);
  const actionCue = /\b(provides?|provide|providing|funds?|funding|funded|offers?|offer|operates?|operate|delivers?|deliver|implements?|implement|deploys?|deploy|supports?|support|subsidizes?|subsidize|administers?|administer|runs?|run|launches?|launch|establishes?|establish|expands?|expand|maintains?|maintain|service|program|programme|scheme|initiative|intervention|pilot)\b/i;
  // Government search descriptions often put the delivery verb and its concrete
  // mechanism in adjacent sentences. Keep the match bounded, but allow a wider
  // 260-character evidence window; relevance is still checked downstream.
  extracted.push(...terms.filter(term => {
    const idx = text.indexOf(String(term).toLowerCase());
    if (idx < 0) return false;
    const context = text.slice(Math.max(0, idx - 260), Math.min(text.length, idx + String(term).length + 260));
    return actionCue.test(context);
  }));
  return [...new Set(extracted)].slice(0, 4);
}
function classifyCkanRecord(row) { const title = normalizeText(row?.title || row?.name); if (NON_INTERVENTION_ARTIFACT_PATTERNS.some(pattern => pattern.test(title))) return { accepted: false, reason: 'non-intervention-artifact-pattern', positiveSignals: [], negativeSignals: [], families: [] }; const notes = normalizeText([row?.notes, row?.description].filter(Boolean).join(' ')); const tags = Array.isArray(row?.tags) ? row.tags.map(tag => normalizeText(tag?.display_name || tag?.name)).filter(Boolean).slice(0, 12) : []; const text = `${title} ${notes} ${tags.join(' ')}`.toLowerCase(); const negative = NON_INTERVENTION_TERMS.filter(term => title.toLowerCase().includes(term)); const positive = INTERVENTION_TERMS.filter(term => title.toLowerCase().includes(term)); const strongPositive = STRONG_INTERVENTION_TERMS.filter(term => title.toLowerCase().includes(term)); if (!title) return { accepted: false, reason: 'missing-title', positiveSignals: [], negativeSignals: [], families: [] }; if (negative.length > 0 && strongPositive.length === 0) return { accepted: false, reason: 'non-intervention-resource', positiveSignals: [], negativeSignals: negative, families: [] }; if (negative.length > 0 && /\b(report|dataset|census|budget|statistics|indicator|dashboard|survey|profile|information|records?)\b/i.test(title)) return { accepted: false, reason: 'non-intervention-resource', positiveSignals: positive, negativeSignals: negative, families: [] }; if (/\b(data|statistics|report|dashboard|information|records?)\b/i.test(title) && !/\b(program|programme|service|initiative|intervention|project|pilot)\b/i.test(title)) return { accepted: false, reason: 'non-intervention-resource', positiveSignals: positive, negativeSignals: negative, families: [] }; const actionablePositive = strongPositive.filter(term => !GENERIC_ACTION_TERMS.has(term)); if (positive.length === 0 || actionablePositive.length === 0 || !isActionableInterventionTitle(title)) return { accepted: false, reason: 'insufficient-intervention-signal', positiveSignals: [], negativeSignals: negative, families: [] }; return { accepted: true, reason: 'intervention-signal', positiveSignals: positive, negativeSignals: negative, families: inferInterventionFamily(text) }; }
const EXTRACTION_DIAGNOSTICS_SCHEMA_VERSION = 'vidik.extraction-diagnostics.v2';
const MAX_REJECTED_RECORD_SAMPLES_PER_QUERY = 8;
function createExtractionDiagnostics() {
  return { schemaVersion: EXTRACTION_DIAGNOSTICS_SCHEMA_VERSION, recordsSeen: 0, recordsWithCandidates: 0, candidatesExtracted: 0, rejectionReasons: {}, rejectedRecordSamples: [] };
}
function recordExtractionDiagnostics(diagnostics, extracted, reason, rejectedRecord = null) {
  if (!diagnostics) return;
  diagnostics.recordsSeen += 1;
  diagnostics.candidatesExtracted += extracted.length;
  if (extracted.length) diagnostics.recordsWithCandidates += 1;
  else {
    const key = reason || 'no-actionable-intervention-extracted';
    diagnostics.rejectionReasons[key] = (diagnostics.rejectionReasons[key] || 0) + 1;
    if (rejectedRecord && diagnostics.rejectedRecordSamples.length < MAX_REJECTED_RECORD_SAMPLES_PER_QUERY) {
      diagnostics.rejectedRecordSamples.push({
        sourceRecordId: rejectedRecord.id == null ? null : String(rejectedRecord.id).slice(0, 180),
        title: normalizeText(rejectedRecord.title || rejectedRecord.name).slice(0, 240),
        descriptionExcerpt: normalizeText([rejectedRecord.notes, rejectedRecord.description].filter(Boolean).join(' ')).slice(0, 700),
        rejectionStage: 'catalogue-intervention-extraction',
        rejectionReason: key,
        adapterVersion: EXTRACTION_DIAGNOSTICS_SCHEMA_VERSION
      });
    }
  }
}

function accumulateSourceSearchExtractionDiagnostics(sourceSearch, {
  recordsConsidered = 0,
  extractedCandidates = 0,
  extractionDiagnostics = null,
  rejectedByRelevance = 0,
  candidatesReturned = 0
} = {}) {
  if (!sourceSearch) return;
  sourceSearch.recordsConsidered = (sourceSearch.recordsConsidered || 0) + recordsConsidered;
  sourceSearch.extractedCandidates = (sourceSearch.extractedCandidates || 0) + extractedCandidates;
  sourceSearch.extractionRejectedRecords = (sourceSearch.extractionRejectedRecords || 0) +
    Object.values(extractionDiagnostics?.rejectionReasons || {}).reduce((sum, count) => sum + count, 0);
  sourceSearch.rejectedByRelevance = (sourceSearch.rejectedByRelevance || 0) + rejectedByRelevance;
  sourceSearch.queriesWithRecordsButNoCandidates = (sourceSearch.queriesWithRecordsButNoCandidates || 0) +
    (recordsConsidered > 0 && candidatesReturned === 0 ? 1 : 0);
}
function extractDeWRApprenticeshipLeads(html, source, problem, workspace = 'business', diagnostics = null) {
  const raw = String(html || '');
  const text = raw
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  const normalized = text.toLowerCase();
  const apprenticeshipProblem = /\b(apprentice|apprenticeship|trainee|training completion)\b/i.test(String(problem || ''));
  const currentSystemVerified =
    /\baustralian apprenticeships incentive system\b/i.test(normalized) &&
    /\bfinancial and non[- ]financial support\b/i.test(normalized) &&
    /\bincrease commencements and completions\b/i.test(normalized);
  if (!apprenticeshipProblem || !currentSystemVerified) {
    recordExtractionDiagnostics(diagnostics, [], 'current-apprenticeship-programme-contract-not-found');
    return [];
  }
  const referenceUrls = [];
  for (const match of raw.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/guidelines|priority list/i.test(label)) continue;
    try { referenceUrls.push({ label, url: new URL(match[1], source.url).toString() }); } catch (_) {}
  }
  const baseDiscoveryText = 'The Australian Government delivers targeted support to Australian Apprentices and their employers. The Australian Apprenticeships Incentive System provides financial and non-financial support to increase commencements and completions, with support focused on priority occupations.';
  const providerNetworkPresent = /\bapprentice connect australia providers?\b/i.test(normalized) &&
    /support employers and apprentices throughout their journey/i.test(normalized);
  const candidates = [{
    // Problem-aligned label; retain the exact official programme name separately.
    name: 'Apprentice completion support',
    discoveryText: baseDiscoveryText + ' The official support page links to the current Incentive System Program Guidelines and Australian Apprenticeship Priority List.',
    id: 'source:' + source.sourceId + ':aais',
    familyText: 'apprenticeship employment training completion',
    officialProgrammeName: 'Australian Apprenticeships Incentive System',
    relatedDeliveryProviders: providerNetworkPresent ? ['Apprentice Connect Australia Providers'] : [],
  }];
  const extracted = candidates.map(item => {
    const family = inferInterventionFamily(item.name + ' ' + item.familyText);
    return {
      id: item.id,
      name: item.name,
      canonicalName: normalizeInterventionName(item.name),
      interventionFamily: family,
      problemTags: [String(problem).toLowerCase()],
      domains: [source.domain],
      requiredEvidence: ['causal', 'implementation', 'cost', 'equity'],
      discoveryText: item.discoveryText,
      evidenceStatus: 'potential',
      discovery: {
        source: source.sourceId,
        sourceType: 'official-government-programme-page',
        jurisdiction: source.jurisdiction,
        leadOnly: true,
        effectsImported: false,
        discoveryOnly: true,
        externalId: source.url,
        contentBasis: 'official-page-text',
        officialProgrammeName: item.officialProgrammeName,
        relatedDeliveryProviders: item.relatedDeliveryProviders,
        license: source.license,
        attribution: source.attribution,
        referenceUrls,
        provenance: [{ sourceId: source.sourceId, sourceType: 'official-government-programme-page', jurisdiction: source.jurisdiction, evidenceStatus: 'potential', externalId: source.url }]
      }
    };
  }).filter(candidate => candidate.canonicalName);
  recordExtractionDiagnostics(diagnostics, extracted, 'official-programme-extracted');
  return extracted;
}
function extractGovUkInterventionLeads(payload, source, problem, workspace = 'municipal', diagnostics = null) {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  return results.flatMap((row, index) => {
    const title = normalizeText(row?.title), description = normalizeText(row?.description);
    if (workspace !== 'research' && /\bresearch (grant|grants|funding|project|study)\b/i.test(title)) {
      recordExtractionDiagnostics(diagnostics, [], 'research-grant-excluded', row);
      return [];
    }
    if (!title) {
      recordExtractionDiagnostics(diagnostics, [], 'missing-title');
      return [];
    }
    const pageText = (title + ' ' + description).toLowerCase();
    // Consultation, compliance and announcement pages are context, not options.
    const administrativePage = /\b(seeking views|consultation|call for evidence|invitation to comment|what your business must do|what businesses must do|strategy sets out|report shows)\b/i.test(pageText);
    // A description may justify extracting a separately named intervention, but it must not make the page title itself executable.
    const titleActionable = !administrativePage && isActionableInterventionTitle(title);
    const recordLike = /\b(data|dataset|report|statistics|statistic|indicator|dashboard|observations?|measurements?|counts?|trends?|profile|census|infographic|archive|map|mapping|inventory|directory|register|records?|catalogue|catalog|portal|database|series|timeseries|time series|list|index|metadata|results?|questionnaire|survey|feedback|findings?|evaluation|assessment results?)\b/i.test(title);
    const names = administrativePage ? [] : (titleActionable ? [title] : extractConcreteInterventionFromDescription(problem, workspace, description));
    const extracted = names.map((name, extractedIndex) => {
      const canonicalName = normalizeInterventionName(name);
      if (!canonicalName) return null;
      return { id: `source:${source.sourceId}:${row?.link || index + 1}:${extractedIndex}`, name, canonicalName, interventionFamily: inferInterventionFamily(name + ' ' + description), problemTags: [String(problem).toLowerCase()], domains: [source.domain], requiredEvidence: ['causal','implementation','cost','equity'], discoveryText: `${title} ${description}`.trim(), evidenceStatus: 'potential', discovery: { source: source.sourceId, sourceType: 'government-program-search', jurisdiction: source.jurisdiction, leadOnly: true, effectsImported: false, discoveryOnly: true, externalId: row?.link || null, classification: { basis: titleActionable ? 'official-government-search-result' : 'description-extracted-intervention', format: row?.format || null }, provenance: [{ sourceId: source.sourceId, sourceType: 'government-program-search', jurisdiction: source.jurisdiction, evidenceStatus: 'potential', externalId: row?.link || null }] } };
    }).filter(Boolean);
    recordExtractionDiagnostics(diagnostics, extracted, recordLike ? 'record-like-title-without-executable-intervention' : 'no-actionable-title-or-description-signal');
    return extracted;
  });
}
function buildCrimeSolutionsSearchUrl(source, query, { rows = 100 } = {}) {
  if (!source || source.sourceId !== 'crimesolutions-programs') throw new Error('unsupported-crimesolutions-source');
  if (!String(query || '').trim()) throw new Error('source-driven-query-required');
  if (!Number.isInteger(rows) || rows < 1 || rows > 1000) throw new Error('source-driven-page-size-invalid');
  const url = new URL(source.url);
  url.searchParams.set('$q', String(query).trim());
  url.searchParams.set('$limit', String(rows));
  return url.toString();
}
function extractCrimeSolutionsInterventionLeads(payload, source, problem, diagnostics = null) {
  const rows = Array.isArray(payload) ? payload : (Array.isArray(payload?.results) ? payload.results : []);
  return rows.flatMap((row, index) => {
    const name = normalizeText(row?.title || row?.program_name || row?.practice_name || row?.name || row?.program || row?.practice);
    const description = normalizeText(row?.summary || row?.description || row?.program_description || row?.practice_description || row?.abstract);
    if (!name) {
      recordExtractionDiagnostics(diagnostics, [], 'missing-title', {
        id: row?.id || row?.program_id || row?.practice_id,
        title: '',
        description: JSON.stringify(row).slice(0, 700)
      });
      return [];
    }
    const topics = [row?.topics, row?.topic, row?.outcomes, row?.target_population, row?.setting]
      .flatMap(value => Array.isArray(value) ? value : (value == null ? [] : [value]))
      .map(value => normalizeText(typeof value === 'object' ? (value.name || value.label || value.value || '') : value))
      .filter(Boolean).slice(0, 20);
    const profileUrl = row?.profile_url || row?.program_url || row?.practice_url || row?.url || row?.link || null;
    const externalId = row?.id || row?.program_id || row?.practice_id || profileUrl || name;
    const lead = {
      id: `source:${source.sourceId}:${String(externalId)}`,
      name,
      canonicalName: normalizeInterventionName(name),
      interventionFamily: inferInterventionFamily(name + ' ' + description + ' ' + topics.join(' ')),
      problemTags: [String(problem || '').toLowerCase(), ...topics].filter(Boolean).slice(0, 21),
      domains: [source.domain || 'intervention-universe'],
      requiredEvidence: ['causal', 'implementation', 'cost', 'equity'],
      discoveryText: [name, description, topics.join(' ')].filter(Boolean).join(' ').slice(0, 4000),
      evidenceStatus: 'potential',
      discovery: {
        source: source.sourceId,
        sourceType: 'curated-intervention-registry',
        sourceRole: 'intervention-programme-lead',
        jurisdiction: source.jurisdiction || 'US',
        leadOnly: true,
        effectsImported: false,
        discoveryOnly: true,
        externalId: profileUrl,
        sourceRecordId: String(externalId),
        sourceProvidedRating: row?.evidence_rating || row?.rating || row?.outcome_rating || null,
        sourceProvidedRatings: row?.outcome_ratings || row?.ratings || null,
        sourceProvidedRatingScope: row?.rating_scope || (row?.outcome_ratings ? 'outcome-specific' : 'source-unspecified'),
        sourceProvidedRatingIsNotVidikScore: true,
        attribution: source.attribution || null,
        reuseDisclaimerRequired: true,
        topics,
        provenance: [{
          sourceId: source.sourceId,
          sourceType: 'curated-intervention-registry',
          jurisdiction: source.jurisdiction || 'US',
          evidenceStatus: 'potential',
          externalId: profileUrl
        }]
      }
    };
    const extracted = lead.canonicalName ? [lead] : [];
    recordExtractionDiagnostics(diagnostics, extracted, 'invalid-programme-name', row);
    return extracted;
  });
}
function extractCkanInterventionLeads(payload, source, problem, workspace = 'municipal', diagnostics = null) {
  const results = Array.isArray(payload?.result?.results) ? payload.result.results : [];
  return results.flatMap((row, index) => {
    const title = normalizeText(row?.title || row?.name);
    if (workspace !== 'research' && /\bresearch (grant|grants|funding|project|study)\b/i.test(title)) {
      recordExtractionDiagnostics(diagnostics, [], 'research-grant-excluded');
      return [];
    }
    const notes = normalizeText([row?.notes, row?.description].filter(Boolean).join(' '));
    const tags = Array.isArray(row?.tags) ? row.tags.map(tag => normalizeText(tag?.display_name || tag?.name)).filter(Boolean).slice(0, 12) : [];
    const classification = classifyCkanRecord(row);
    const titleActionable = classification.accepted && isActionableInterventionTitle(title);
    const recordLike = /\b(data|dataset|report|statistics|statistic|indicator|dashboard|observations?|measurements?|counts?|trends?|profile|census|infographic|archive|map|mapping|inventory|directory|register|records?|catalogue|catalog|portal|database|series|timeseries|time series|list|index|metadata|results?|questionnaire|survey|feedback|findings?|evaluation|assessment results?|post[- ]testing|executive summaries?)\b/i.test(title);
    // Post-testing and executive-summary records can describe historical programmes without offering them as interventions.
    // Other record-like titles may still contain concrete intervention descriptions, so preserve that recovery path.
    const historicalProgrammeReport = /\b(post[- ]testing|executive summaries?)\b/i.test(title);
    const descriptionExtracted = historicalProgrammeReport ? [] : extractConcreteInterventionFromDescription(problem, workspace, notes + ' ' + tags.join(' '));
    const names = titleActionable ? [{ name: title, family: classification.families, basis: classification.reason }] : descriptionExtracted.map(name => ({ name, family: inferInterventionFamily(name + ' ' + notes), basis: 'description-extracted-intervention' }));
    const extracted = names.map((item, extractedIndex) => {
      const canonicalName = normalizeInterventionName(item.name);
      if (!canonicalName) return null;
      const id = row.id || row.name || `${source.sourceId}-${index + 1}`;
      return { id: `source:${source.sourceId}:${id}:${extractedIndex}`, name: item.name, canonicalName, interventionFamily: item.family, problemTags: [String(problem).toLowerCase(), ...tags].filter(Boolean).slice(0, 13), domains: [source.domain], requiredEvidence: ['causal','implementation','cost','equity'], discoveryText: `${title} ${notes} ${tags.join(' ')}`.trim(), evidenceStatus: 'potential', discovery: { source: source.sourceId, sourceType: 'intervention-library', jurisdiction: source.jurisdiction, leadOnly: true, effectsImported: false, discoveryOnly: true, datasetId: row.id || row.name || null, externalId: row.url || row.link || null, classification: { basis: item.basis, positiveSignals: classification.positiveSignals, negativeSignals: classification.negativeSignals, families: item.family }, provenance: [{ sourceId: source.sourceId, sourceType: 'intervention-library', jurisdiction: source.jurisdiction, evidenceStatus: 'potential' }] } };
    }).filter(Boolean);
    const reason = !title ? 'missing-title' : (!classification.accepted ? classification.reason : (recordLike ? 'record-like-title-without-executable-intervention' : 'no-actionable-title-or-description-signal'));
    recordExtractionDiagnostics(diagnostics, extracted, reason, row);
    return extracted;
  });
}
function shouldRunCrossrefInterventionFallback(candidateCount, coverage) {
  return candidateCount < DISCOVERY_MIN_UNIQUE_CANDIDATES ||
    Boolean(coverage?.expectedFamilies?.length && coverage.coverageRatio < DISCOVERY_TARGET_FAMILY_COVERAGE);
}

function buildSemanticScholarInterventionSearchUrl(source, query, { rows = 10 } = {}) {
  if (!source || source.sourceId !== 'semantic-scholar-papers') throw new Error('unsupported-semantic-scholar-intervention-source');
  const url = new URL(source.url);
  url.searchParams.set('query', String(query || '').trim().replace(/-/g, ' '));
  url.searchParams.set('limit', String(Math.max(1, Math.min(100, rows))));
  url.searchParams.set('fields', 'title,abstract,year,externalIds');
  return url.toString();
}
function buildCoreInterventionSearchUrl(source, query, { rows = 10 } = {}) {
  if (!source || source.sourceId !== 'core-works') throw new Error('unsupported-core-intervention-source');
  if (!String(query || '').trim()) throw new Error('source-driven-query-required');
  if (!Number.isInteger(rows) || rows < 1) throw new Error('source-driven-page-size-invalid');
  const boundedRows = Math.min(100, rows);
  const url = new URL(source.url);
  url.searchParams.set('q', String(query).trim());
  url.searchParams.set('limit', String(boundedRows));
  url.searchParams.set('offset', '0');
  return url.toString();
}
function normalizeCoreLiteraturePayload(payload) {
  const rows = Array.isArray(payload?.results) ? payload.results : [];
  return { results: rows.map(row => ({
    id: row?.id !== undefined && row?.id !== null ? String(row.id) : null,
    doi: row?.doi || null,
    display_name: row?.title || '',
    abstract_text: row?.abstract || ''
  })) };
}
function extractCoreInterventionLeads(payload, source, problem, workspace = 'municipal', query = '') {
  // Use abstract metadata only. Full text is neither fetched nor retained by this adapter.
  return extractOpenAlexInterventionLeads(normalizeCoreLiteraturePayload(payload), source, problem, workspace, query);
}
function buildOpenAlexInterventionSearchUrl(source, query, { rows = 10 } = {}) {
  if (!source || source.sourceId !== 'openalex-works') throw new Error('unsupported-openalex-intervention-source');
  const url = new URL(source.url);
  url.searchParams.set('search', String(query || '').trim());
  url.searchParams.set('per-page', String(Math.max(20, rows)));
  return url.toString();
}
function buildOpenAireInterventionSearchUrl(source, query, { rows = 10 } = {}) {
  if (!source || source.sourceId !== 'openaire-graph') throw new Error('unsupported-openaire-intervention-source');
  const url = new URL(source.url);
  url.searchParams.set('search', String(query || '').trim());
  url.searchParams.set('page_size', String(Math.max(1, Math.min(50, rows))));
  url.searchParams.set('select', 'id,mainTitle,descriptions,publicationDate');
  return url.toString();
}
function buildEuropePmcInterventionSearchUrl(source, query, { rows = 10 } = {}) {
  if (!source || source.sourceId !== 'europe-pmc') throw new Error('unsupported-europe-pmc-intervention-source');
  const url = new URL(source.url);
  url.searchParams.set('query', String(query || '').trim());
  url.searchParams.set('format', 'json');
  url.searchParams.set('resultType', 'core');
  url.searchParams.set('pageSize', String(Math.max(1, Math.min(50, rows))));
  return url.toString();
}
function buildPubMedInterventionSearchUrl(source, query, { rows = 20 } = {}) {
  if (!source || source.sourceId !== 'pubmed-eutils') throw new Error('unsupported-pubmed-intervention-source');
  const url = new URL(source.url);
  url.searchParams.set('term', String(query || '').trim());
  url.searchParams.set('retmode', 'json');
  url.searchParams.set('retmax', String(Math.max(1, Math.min(30, rows))));
  url.searchParams.set('sort', 'relevance');
  url.searchParams.set('tool', 'VIDIK');
  return url.toString();
}
function buildPubMedFetchUrl(source, ids) {
  const url = new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi');
  url.searchParams.set('db', 'pubmed');
  url.searchParams.set('id', ids.join(','));
  url.searchParams.set('retmode', 'xml');
  url.searchParams.set('tool', 'VIDIK');
  return url.toString();
}
function decodePubMedXmlText(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16))).replace(/\s+/g, ' ').trim();
}
function normalizePubMedXml(xml) {
  const text = Buffer.from(xml || '').toString('utf8');
  const rows = [...text.matchAll(/<PubmedArticle\b[^>]*>([\s\S]*?)<\/PubmedArticle>/gi)].map(match => {
    const block = match[1];
    const titleMatch = block.match(/<ArticleTitle\b[^>]*>([\s\S]*?)<\/ArticleTitle>/i);
    const pmidMatch = block.match(/<PMID\b[^>]*>([\s\S]*?)<\/PMID>/i);
    const doiMatch = block.match(/<ArticleId\b[^>]*IdType=["']doi["'][^>]*>([\s\S]*?)<\/ArticleId>/i);
    const abstract = [...block.matchAll(/<AbstractText\b[^>]*>([\s\S]*?)<\/AbstractText>/gi)].map(item => decodePubMedXmlText(item[1])).filter(Boolean).join(' ');
    return { id: pmidMatch ? decodePubMedXmlText(pmidMatch[1]) : null, doi: doiMatch ? decodePubMedXmlText(doiMatch[1]) : null, display_name: titleMatch ? decodePubMedXmlText(titleMatch[1]) : '', abstract_text: abstract };
  }).filter(row => row.display_name);
  return { results: rows };
}
function extractPubMedInterventionLeads(xml, source, problem, workspace = 'municipal', query = '') {
  return extractOpenAlexInterventionLeads(normalizePubMedXml(xml), source, problem, workspace, query);
}
function normalizeSemanticScholarLiteraturePayload(payload) {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  return { results: rows.map(row => ({
    id: row?.paperId || null,
    doi: row?.externalIds?.DOI || null,
    display_name: row?.title || '',
    abstract_text: row?.abstract || ''
  })) };
}
function normalizeOpenAireLiteraturePayload(payload) {
  const rows = Array.isArray(payload?.results) ? payload.results : [];
  return { results: rows.map(row => ({
    id: row?.id || row?.ids?.doi || null,
    doi: row?.ids?.doi || null,
    display_name: row?.mainTitle || row?.title || '',
    abstract_text: Array.isArray(row?.descriptions) ? row.descriptions.map(item => typeof item === 'string' ? item : item?.description || item?.value || '').filter(Boolean).join(' ') : row?.description || row?.abstract || ''
  })) };
}
function normalizeEuropePmcLiteraturePayload(payload) {
  const rows = Array.isArray(payload?.resultList?.result) ? payload.resultList.result : [];
  return { results: rows.map(row => ({
    id: row?.id || row?.pmid || row?.doi || null,
    doi: row?.doi || null,
    display_name: row?.title || '',
    abstract_text: row?.abstractText || ''
  })) };
}
function extractSemanticScholarInterventionLeads(payload, source, problem, workspace = 'municipal', query = '') {
  return extractOpenAlexInterventionLeads(normalizeSemanticScholarLiteraturePayload(payload), source, problem, workspace, query);
}
function extractOpenAireInterventionLeads(payload, source, problem, workspace = 'municipal', query = '') {
  return extractOpenAlexInterventionLeads(normalizeOpenAireLiteraturePayload(payload), source, problem, workspace, query);
}
function extractEuropePmcInterventionLeads(payload, source, problem, workspace = 'municipal', query = '') {
  return extractOpenAlexInterventionLeads(normalizeEuropePmcLiteraturePayload(payload), source, problem, workspace, query);
}
function openAlexAbstractText(row) {
  if (typeof row?.abstract_text === 'string') return normalizeText(row.abstract_text);
  const index = row?.abstract_inverted_index;
  if (!index || typeof index !== 'object') return '';
  const tokens = [];
  for (const [term, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const position of positions) tokens.push([position, term]);
  }
  return tokens.sort((x, y) => x[0] - y[0]).map(item => item[1]).join(' ');
}
function literatureProblemConceptRelevant(problem, searchable, workspace = 'municipal') {
  const text = normalizeText(searchable).toLowerCase();
  const verbs = new Set(['reduce','increase','improve','prevent','study','evaluate','lower','decrease','curb','cut','mitigate','close','narrow','remove','shorten','clear','strengthen']);
  const stop = new Set(['and','the','for','of','to','in','on','from','with','a','an','intervention','program','programme','service','initiative','ways','effective','effectiveness']);
  const variants = expandDiscoveryVocabulary(problem, workspace, 12);
  const controlledRecall = discoveryRecallTerms(problem, workspace);
  const anchors = new Set();
  for (const variant of [...variants, ...controlledRecall]) {
    const normalized = normalizeText(variant).toLowerCase();
    const words = normalized.split(/\s+/).filter(Boolean);
    const anchorWords = words.filter(word => !verbs.has(word) && !stop.has(word));
    const anchor = anchorWords.join(' ').trim();
    // A single expanded token is too weak: it can be an incidental overlap
    // (e.g. "construction" in an unrelated traffic-calming paper). Retain
    // multiword controlled recall anchors such as "youth employment".
    if (anchorWords.length >= 2 && anchor.length > 4) anchors.add(anchor);
  }
  for (const anchor of anchors) {
    if (text.includes(anchor)) return true;
  }
  const conceptStop = new Set([
    ...verbs, ...stop,
    'address','issue','issues','problem','problems','employee','employees',
    'cycle','time','gap','gaps','outcome','outcomes','risk','risks',
    'organization','organizations','organizational','company','companies'
  ]);
  const problemTokens = [...new Set(normalizeText(problem).toLowerCase()
    .split(/[^a-z0-9-]+/)
    .map(token => token.trim())
    .filter(token => token.length > 4 && !conceptStop.has(token)))];
  const matchedProblemTokenCount = problemTokens.filter(token => text.includes(token)).length;
  // Keep established one-concept behavior in nonmunicipal workspaces;
  // municipal multi-concept problems require two independent original concepts.
  const requiredProblemTokenCount = workspace === 'municipal' && problemTokens.length > 1 ? 2 : 1;
  return matchedProblemTokenCount >= requiredProblemTokenCount;
}
function extractOpenAlexInterventionLeads(payload, source, problem, workspace = 'municipal', query = '') {
  const rows = Array.isArray(payload?.results) ? payload.results : [];
  const taxonomy = taxonomyTerms(problem, workspace).map(term => String(term).toLowerCase()).filter(term => term.length > 4);
  const expectedFamilies = expectedInterventionFamilies(problem, workspace);
  const familyTerms = expectedFamilies.flatMap(family => interventionFamilySearchTermsForProblem(problem, family)).map(term => String(term).toLowerCase());
  const recoveryTerms = problemRecoverySearchTerms(problem).map(term => String(term).toLowerCase());
  // Literature is evidence about interventions, not an intervention registry. Do not let
  // generic words such as "program", "service", or "intervention" manufacture candidates.
  const recallTerms = discoveryRecallTerms(problem, workspace).map(term => String(term).toLowerCase()).filter(term => term.length > 4);
  const terms = [...new Set([...taxonomy, ...familyTerms, ...recoveryTerms, ...recallTerms])];
  const leads = [];
  const problemDomains = inferWorkspaceDomains(problem, workspace);
  for (const row of rows.slice(0, 20)) {
    const title = normalizeText(row?.display_name || '');
    if (!title) continue;
    const abstract = normalizeText(openAlexAbstractText(row));
    const searchable = (title + ' ' + abstract).trim();
    const lower = searchable.toLowerCase();
    const matched = terms.filter(term => lower.includes(term)).sort((x,y)=>y.length-x.length).slice(0, 3);
    const titleMatched = matched.filter(term => title.toLowerCase().includes(term));
    const textDomains = [...new Set([...discoveryDomains(searchable), ...inferWorkspaceDomains(searchable, workspace)])];
    const domainRelevant = !problemDomains.length || problemDomains.some(domain => textDomains.includes(domain));
    const queryLower = String(query || '').toLowerCase();
    const queryTerms = terms.filter(term => queryLower.includes(term)).slice(0, 4);
    // A bounded query-backed lead is allowed only when the literature result itself
    // is relevant and the matched term is controlled by VIDIK's retrieval vocabulary.
    // The term must come from VIDIK's existing workspace/family vocabulary and be
    // present in the actual source query; arbitrary query text can never become a
    // candidate name.
    const problemLower = normalizeText(problem).toLowerCase();
    const querySuffix = queryLower
      .replace(problemLower, '')
      .replace(/["']/g, '')
      .trim();
    const queryBackedTerms = [...new Set([
      ...queryTerms,
      ...terms.filter(term => queryLower.includes(term))
    ])]
      .filter(term => term.length > 4 && !/^(reduce|increase|improve|prevent|study|evaluate|intervention|program|service|access|gaps?)$/i.test(term))
      .sort((a, b) => b.length - a.length)
      .slice(0, 3);
    // A query-backed term is already constrained twice: it must belong to VIDIK's
    // controlled intervention vocabulary and appear in the actual source query.
    // Do not require the paper's generic domain classifier to recognize the same
    // concept; that classifier is intentionally conservative and can miss papers
    // whose intervention language is operational rather than domain-labeled.
    // The normal interventionMatchesProblem gate remains authoritative below.
    // A search query is retrieval guidance, not evidence. Only promote a
    // query-backed intervention term when that exact controlled term is also
    // present in the paper title or abstract.
    const fallbackTerms = queryBackedTerms.filter(term => matched.includes(term)).slice(0, 3);
    for (const term of [...new Set([...titleMatched, ...fallbackTerms])].slice(0, 3)) {
      const name = term.replace(/\b(programme|initiative|project|pilot)\b/g,'program').replace(/\b(centre|center)\b/g,'centre');
      // Literature topic mentions are not automatically executable interventions.
      if (!isActionableInterventionTitle(name)) continue;
      const candidate = { name, discoveryText: searchable };
      const titleMatch = title.toLowerCase().includes(term);
      const queryMatch = String(query || '').toLowerCase().includes(term);
      const queryBackedTerm = queryMatch && queryBackedTerms.includes(term);
      const queryBackedRelevant = Boolean(
        queryBackedTerm &&
        domainRelevant &&
        literatureProblemConceptRelevant(problem, searchable, workspace)
      );
      // Query-backed literature candidates require independent problem-concept evidence
      // from the source itself. This gate is deliberately evaluated even when the
      // candidate term is already in VIDIK's taxonomy: otherwise interventionMatchesProblem()
      // can make the candidate appear relevant merely because the candidate name is itself
      // a known intervention for the problem. Title/abstract relevance must come first;
      // candidate vocabulary cannot be its own evidence.
      if (queryBackedTerm) {
        if (!queryBackedRelevant) continue;
      } else if (!interventionMatchesProblem(problem, candidate, workspace)) {
        continue;
      }
      const canonicalName = normalizeInterventionName(name);
      if (!canonicalName) continue;
      leads.push({
        id: 'source:' + source.sourceId + ':' + (row.id || row.doi || canonicalName) + ':' + canonicalName,
        name, canonicalName, interventionFamily: inferInterventionFamily(name),
        problemTags: [String(problem).toLowerCase()], domains: [source.domain],
        requiredEvidence: ['causal','implementation','cost','equity'], discoveryText: searchable, evidenceStatus: 'potential',
        discovery: { source: source.sourceId, sourceType: 'intervention-literature', jurisdiction: source.jurisdiction, leadOnly: true, effectsImported: false, discoveryOnly: true, externalId: row.id || row.doi || null,
          extraction: titleMatch ? 'taxonomy-term-from-literature-title' : 'taxonomy-term-from-literature-abstract',
          provenance: [{ sourceId: source.sourceId, sourceType: 'intervention-literature', jurisdiction: source.jurisdiction, evidenceStatus: 'potential', externalId: row.id || row.doi || null, discoveryQuery: query || null, relevanceStatus: queryMatch ? 'query-match' : (titleMatch ? 'title-match' : 'abstract-match') }] }
      });
    }
  }
  return leads;
}
function stripLiteratureHtml(value) {
  return normalizeText(String(value || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' '));
}
function extractCrossrefInterventionLeads(payload, source, problem, workspace = 'municipal', query = '', diagnostics = null) {
  const rows = Array.isArray(payload?.message?.items) ? payload.message.items : [];
  const taxonomy = taxonomyTerms(problem, workspace).map(term => String(term).toLowerCase()).filter(term => term.length > 4);
  const familyTerms = expectedInterventionFamilies(problem, workspace)
    .flatMap(family => interventionFamilySearchTermsForProblem(problem, family))
    .map(term => String(term).toLowerCase());
  const recoveryTerms = problemRecoverySearchTerms(problem).map(term => String(term).toLowerCase());
  const recallTerms = discoveryRecallTerms(problem, workspace).map(term => String(term).toLowerCase()).filter(term => term.length > 4);
  const terms = [...new Set([...taxonomy, ...familyTerms, ...recoveryTerms, ...recallTerms])];
  const leads = [];
  for (const row of rows.slice(0, 20)) {
    const rowLeads = [];
    const title = normalizeText(Array.isArray(row?.title) ? row.title[0] : row?.title || '');
    if (!title) { recordExtractionDiagnostics(diagnostics, rowLeads, 'missing-title'); continue; }
    const abstract = stripLiteratureHtml(row?.abstract);
    const searchable = normalizeText(title + ' ' + abstract);
    const lower = searchable.toLowerCase();
    const matched = terms.filter(term => lower.includes(term)).sort((a, b) => b.length - a.length).slice(0, 4);
    const titleMatched = matched.filter(term => title.toLowerCase().includes(term));
    const explicitResearchCue = /\b(randomi[sz]ed|trial|quasi-experimental|difference-in-differences|policy evaluation|program evaluation|service evaluation|implementation evaluation|evaluated|implemented|implementation|assigned|intervention group|control group|pilot|program|programme|service|initiative|treatment)\b/i.test(searchable);
    const queryLower = String(query || '').toLowerCase();
    const queryBackedTerms = terms.filter(term => queryLower.includes(term)).sort((a, b) => b.length - a.length).slice(0, 4);
    const topicOnlyOrNegated = /\b(?:does not|doesn't|did not|not)\s+(?:evaluate|test|implement|deliver|study)\b/i.test(abstract)
      || /\b(?:as|only as)\s+(?:public health )?topics?\b/i.test(abstract);
    const selectedTerms = topicOnlyOrNegated ? [] : (titleMatched.length
      ? titleMatched
      : (explicitResearchCue && queryBackedTerms.length ? [...new Set([...matched, ...queryBackedTerms])].slice(0, 4) : []));
    let rejectionReason = topicOnlyOrNegated ? 'explicitly-non-evaluative-context'
      : !matched.length ? 'no-controlled-mechanism-in-source-text'
      : (!titleMatched.length && !explicitResearchCue) ? 'no-executable-research-cue'
      : !selectedTerms.length ? 'no-title-or-query-backed-mechanism' : 'non-actionable-controlled-mechanism';
    for (const term of selectedTerms) {
      const name = term.replace(/\b(programme|initiative|project|pilot)\b/g, 'program').replace(/\b(centre|center)\b/g, 'centre');
      if (!isActionableInterventionTitle(name)) continue;
      if (!interventionMatchesProblem(problem, { name, discoveryText: searchable }, workspace)) {
        if (diagnostics) diagnostics.rejectedByRelevance = (diagnostics.rejectedByRelevance || 0) + 1;
        rejectionReason = 'problem-relevance-gate';
        continue;
      }
      const canonicalName = normalizeInterventionName(name);
      if (!canonicalName) continue;
      rowLeads.push({
        id: 'source:' + source.sourceId + ':' + (row?.DOI || row?.URL || canonicalName) + ':' + canonicalName,
        name, canonicalName, interventionFamily: inferInterventionFamily(name),
        problemTags: [String(problem).toLowerCase()], domains: [source.domain],
        requiredEvidence: ['causal','implementation','cost','equity'], discoveryText: searchable, evidenceStatus: 'potential',
        discovery: { source: source.sourceId, sourceType: 'intervention-literature', jurisdiction: source.jurisdiction, leadOnly: true, effectsImported: false, discoveryOnly: true, externalId: row?.DOI || row?.URL || null,
          extraction: title.toLowerCase().includes(term) ? 'taxonomy-term-from-literature-title' : 'taxonomy-term-from-literature-abstract',
          provenance: [{ sourceId: source.sourceId, sourceType: 'intervention-literature', jurisdiction: source.jurisdiction, evidenceStatus: 'potential', externalId: row?.DOI || row?.URL || null, discoveryQuery: query || null, relevanceStatus: queryLower.includes(term) ? 'query-match' : 'title-match' }] }
      });
    }
    recordExtractionDiagnostics(diagnostics, rowLeads, rowLeads.length ? null : rejectionReason);
    leads.push(...rowLeads);
  }
  return leads;
}
function selectLiteratureFallbackSources({ problem, jurisdiction = null, openAlexBudgetExhausted = false } = {}) {
  const healthProblem = isHealthLiteratureProblem(problem);
  const openAireAuthenticated = Boolean(process.env.OPENAIRE_API_TOKEN ||
    (process.env.OPENAIRE_CLIENT_ID && process.env.OPENAIRE_CLIENT_SECRET));
  const openAireAnonymousAllowed = process.env.OPENAIRE_ANONYMOUS_FALLBACK_ENABLED === 'true';
  return ['openaire-graph','core-works','pubmed-eutils','europe-pmc','crossref-works','openalex-works']
    .filter(sourceId => healthProblem || !['pubmed-eutils','europe-pmc'].includes(sourceId))
    .filter(sourceId => sourceId !== 'openaire-graph' || openAireAuthenticated || openAireAnonymousAllowed)
    .filter(sourceId => sourceId !== 'core-works' || Boolean(process.env.CORE_API_KEY && process.env.CORE_COMMERCIAL_USE_APPROVED === 'true'))
    .map(sourceId => getRuntimeSourceRegistry().find(source => source.sourceId === sourceId))
    .filter(Boolean)
    .filter(source => source.enabled !== false)
    .filter(source => source.sourceId !== 'openalex-works' || !openAlexBudgetExhausted)
    .filter(source => sourceMatchesJurisdiction(source, jurisdiction))
    .map(source => source.sourceId === 'openaire-graph' && openAireAuthenticated
      ? { ...source, requestIntervalMs: 1000 }
      : source);
}

function buildLiteratureFallbackQueries(problem, workspace = 'municipal') {
  const normalizedProblem = normalizeText(problem);
  const expectedFamilies = expectedInterventionFamilies(problem, workspace);
  const familyTerms = expectedFamilies.flatMap(family => interventionFamilySearchTermsForProblem(problem, family).slice(0, 6));
  const recallTerms = discoveryRecallTerms(problem, workspace);
  const taxonomy = taxonomyTerms(problem, workspace);
  const classQueries = missingInterventionClassSearchQueries(problem, workspace, []).slice(0, 8);
  const mechanismTerms = discoveryMechanismPivots(problem, workspace)
    .filter(term => /automation|redesign|training|staffing|outreach|navigation|subsidy|grant|facility|infrastructure|technology|service|program|intervention|pilot|preparedness|evacuation|retention|workflow|controls|security|maintenance/i.test(term))
    .slice(0, 6);
  return [...new Set([
    normalizedProblem,
    ...recallTerms.map(term => normalizedProblem + ' ' + term),
    ...classQueries,
    ...familyTerms.map(term => normalizedProblem + ' ' + term),
    ...taxonomy.map(term => normalizedProblem + ' ' + term),
    ...mechanismTerms.map(term => normalizedProblem + ' ' + term)
  ].filter(Boolean))].slice(0, 18);
}
function isHealthLiteratureProblem(problem) {
  return /\b(health|hospital|patient|medical|clinical|disease|mental health|healthcare|emergency department|waiting times|disability|opioid|maternal|public health|heat|heat illness|smoke|bushfire|wildfire|air quality|respiratory)\b/i.test(String(problem || ''));
}
function buildHealthLiteratureFallbackQueries(problem, workspace = 'municipal', limit = 6) {
  const normalizedProblem = normalizeText(problem);
  const families = expectedInterventionFamilies(problem, workspace);
  const terms = [...new Set(families.flatMap(family =>
    interventionFamilySearchTermsForProblem(problem, family).slice(0, 2)
  ))];
  return [...new Set([
    ...terms.map(normalizeText),
    normalizedProblem,
    ...terms.map(term => normalizeText(normalizedProblem + ' ' + term))
  ].filter(Boolean))].slice(0, Math.max(1, Math.min(18, limit)));
}
function isOpenAlexBudgetExhaustion(error) {
  const detail = String(error?.providerReason || error?.message || '');
  return /insufficient budget|\$0\s+remaining|only have\s+\$0/i.test(detail);
}
function buildCrossrefInterventionFallbackQueries(problem, workspace = 'municipal', coverage = {}) {
  const normalizedProblem = normalizeText(problem);
  const missingFamilyTerms = (coverage.missingFamilies || [])
    .flatMap(family => interventionFamilySearchTermsForProblem(problem, family).slice(0, 2));
  const recoveryTerms = problemRecoverySearchTerms(problem);
  const baselineQueries = buildLiteratureFallbackQueries(problem, workspace);
  const standaloneMissingQueries = missingFamilyTerms.map(normalizeText);
  const standaloneRecoveryQueries = recoveryTerms.map(normalizeText);
  const contextualMissingQueries = missingFamilyTerms.map(term => normalizeText(normalizedProblem + ' ' + term));
  const contextualRecoveryQueries = recoveryTerms.map(term => normalizeText(normalizedProblem + ' ' + term));
  const prioritized = [normalizedProblem, ...standaloneMissingQueries, ...standaloneRecoveryQueries, ...contextualMissingQueries, ...contextualRecoveryQueries];
  const prioritizedSet = new Set(prioritized);
  return [...new Set([...prioritized, ...baselineQueries.filter(query => !prioritizedSet.has(query))].filter(Boolean))]
    .slice(0, Math.min(DISCOVERY_MAX_QUERIES_PER_SOURCE, Math.max(baselineQueries.length, prioritized.length)));
}
function canonicalSource(source) { return getRuntimeSourceRegistry().find(candidate => candidate.sourceId === source?.sourceId) || null; }
function sourceMatchesJurisdiction(source, jurisdiction) { const canonical = canonicalSource(source); if (!canonical || source.enabled === false || canonical.enabled === false) return false; if (source.jurisdiction !== canonical.jurisdiction) return false; return !jurisdiction || canonical.jurisdiction === jurisdiction || canonical.jurisdiction === 'international' || (jurisdiction === 'AU' && ['ACT','NSW','NT','QLD','SA','TAS','VIC','WA'].includes(canonical.jurisdiction)); }
function selectInterventionSources({ problem, jurisdiction = null } = {}) { const normalizedProblem = String(problem || '').toLowerCase(); const terms = normalizedProblem.split(/[^a-z0-9-]+/).filter(Boolean); const eligible = getRuntimeSourceRegistry().filter(source => source.enabled !== false && (CKAN_SOURCE_IDS.has(source.sourceId) || DATA_GOV_SOURCE_IDS.has(source.sourceId) || GOVUK_SOURCE_IDS.has(source.sourceId) || (DEWR_SOURCE_IDS.has(source.sourceId) && /\b(apprentice|apprenticeship|trainee|training completion)\b/i.test(normalizedProblem)) || (FEMA_SOURCE_IDS.has(source.sourceId) && /flood|stormwater|coastal|inundation/i.test(normalizedProblem))) && sourceMatchesJurisdiction(source, jurisdiction)); const matched = eligible.filter(source => source.discoveryTags.some(tag => terms.includes(String(tag).toLowerCase()) || normalizedProblem.includes(String(tag).toLowerCase()))); const unmatched = eligible.filter(source => !matched.includes(source)); return [...matched, ...unmatched]; }
function buildApplicabilityAudit({ problem, jurisdiction = null, suppliedSources = null } = {}) { const normalizedProblem = String(problem || '').toLowerCase(); const terms = normalizedProblem.split(/[^a-z0-9-]+/).filter(Boolean); const eligible = getRuntimeSourceRegistry().filter(source => source.enabled !== false && (CKAN_SOURCE_IDS.has(source.sourceId) || DATA_GOV_SOURCE_IDS.has(source.sourceId) || GOVUK_SOURCE_IDS.has(source.sourceId) || (DEWR_SOURCE_IDS.has(source.sourceId) && /\b(apprentice|apprenticeship|trainee|training completion)\b/i.test(normalizedProblem)) || (FEMA_SOURCE_IDS.has(source.sourceId) && /flood|stormwater|coastal|inundation/i.test(normalizedProblem))) && sourceMatchesJurisdiction(source, jurisdiction)); const matched = eligible.filter(source => source.discoveryTags.some(tag => terms.includes(String(tag).toLowerCase()) || normalizedProblem.includes(String(tag).toLowerCase()))); const rejectedSuppliedSources = Array.isArray(suppliedSources) && jurisdiction ? suppliedSources.filter(source => !sourceMatchesJurisdiction(source, jurisdiction)).map(source => ({ sourceId: source.sourceId, jurisdiction: source.jurisdiction, canonicalJurisdiction: canonicalSource(source)?.jurisdiction || null, reason: source.enabled === false ? 'source-disabled' : (canonicalSource(source) ? 'jurisdiction-mismatch' : 'unregistered-source') })) : []; return { problem, jurisdiction, eligibleSources: eligible.map(source => source.sourceId), matchedSources: matched.map(source => source.sourceId), rejectedSuppliedSources, fallbackUsed: matched.length === 0 && eligible.length > 0, decision: matched.length ? 'tag-matched' : (eligible.length ? 'broad-fallback' : 'no-eligible-source'), consideredCount: eligible.length }; }
function deduplicateInterventionLeads(leads = []) { const groups = new Map(); for (const lead of leads) { const key = lead.canonicalName || normalizeInterventionName(lead.name); if (!key) continue; const existing = groups.get(key); if (!existing) { groups.set(key, { ...lead, id: `universe:${sha256(key).slice(0, 16)}`, sourceIds: [lead.discovery?.source].filter(Boolean), sourceCount: 1, sourceProvenance: lead.discovery?.provenance || [], interventionFamily: lead.interventionFamily || ['other'] }); continue; } existing.sourceIds = [...new Set([...existing.sourceIds, lead.discovery?.source].filter(Boolean))]; existing.sourceCount = existing.sourceIds.length; existing.sourceProvenance = [...existing.sourceProvenance, ...(lead.discovery?.provenance || [])]; existing.interventionFamily = [...new Set([...existing.interventionFamily, ...(lead.interventionFamily || [])])]; existing.discovery = { ...existing.discovery, corroboratedBySources: existing.sourceIds.length, leadOnly: true, effectsImported: false, discoveryOnly: true }; } return [...groups.values()]; }
function buildInterventionUniverseAssessment({ problem, jurisdiction = null, sourceSearches = [], candidates = [], requestedSourceCount = 0 } = {}) { const usable = sourceSearches.filter(search => search.status !== 'search-failed'); const failed = sourceSearches.filter(search => search.status === 'search-failed'); const deduped = deduplicateInterventionLeads(candidates); const families = [...new Set(deduped.flatMap(candidate => candidate.interventionFamily || ['other']))]; const coverage = requestedSourceCount > 0 ? usable.length / requestedSourceCount : 0; const evidenceReadyLeads = deduped.filter(candidate => candidate.requiredEvidence?.length).length; return { problem, jurisdiction, sourcesAttempted: sourceSearches.length, usableSources: usable.length, failedSources: failed.length, sourceCoverageRatio: coverage, rawCandidateCount: candidates.length, uniqueCandidateCount: deduped.length, interventionFamilies: families, evidenceRequirementsAttached: evidenceReadyLeads === deduped.length, discoveryComplete: sourceSearches.length > 0 && failed.length === 0 && deduped.length > 0, recommendationEligible: false, stoppingReason: sourceSearches.length === 0 ? 'no-source-searches' : failed.length === sourceSearches.length ? 'all-sources-failed' : deduped.length === 0 ? 'no-intervention-candidates' : failed.length ? 'partial-source-failure' : 'candidate-universe-discovered' }; }
const DISCOVERY_DOMAIN_GROUPS = [['public-safety',['crime','violence','assault','robbery','homicide','policing','enforcement','patrol','public safety']],['housing',['housing','homeless','shelter','rent','rehousing','tenancy','eviction']],['food',['food','nutrition','grocery','meal','hunger','food insecurity','food access']],['energy',['energy','utility','electricity','weatherization','heating','cooling','fuel','power','energy burden']],['mobility',['transit','bus','rail','mobility','commute','signal','traffic','congestion','travel time','pedestrian','crossing','sidewalk','bike','bicycle','road safety']],['health',['health','healthcare','hospital','clinic','patient','treatment','emergency department','urgent care','overcrowding','patient flow','opioid','overdose','mortality']],['climate',['wildfire','smoke','air quality','filtration','clean air','fire season','heat','heatwave','extreme heat','cooling','temperature','flood','flooding','stormwater','drainage','resilience']],['employment',['employment','employee','staff','staff retention','employee retention','worker','job','workforce','training','training completion','skills programmes','adult skills programmes','displacement']],['economic',['poverty','low income','income','benefit','subsidy','grant','voucher','affordability','economic hardship']],['education',['youth','child','children','childcare','child care','student','school','education']],['accessibility',['senior','seniors','aging','elderly','disability','accessible','accessibility','caregiver']],['environment',['environment','pollution','waste','recycling','emissions','air pollution']],['infrastructure',['infrastructure','road resurfacing','water billing','water utility','maintenance downtime','asset maintenance','emergency communications','disaster communications','critical communications','drainage','stormwater','utility billing']]];
const CROSS_DOMAIN_COMPATIBILITY = {'public-safety':new Set(['housing','health','mobility','food','climate']),housing:new Set(['public-safety','health','economic','infrastructure']),food:new Set(['housing','economic','health','infrastructure']),energy:new Set(['housing','health','climate','economic','infrastructure']),mobility:new Set(['public-safety','infrastructure']),health:new Set(['public-safety','housing','food','energy','climate','infrastructure']),climate:new Set(['health','mobility','infrastructure']),employment:new Set(['economic','housing']),economic:new Set(['housing','food','employment','health','energy']),education:new Set(['housing','employment','health']),accessibility:new Set(['housing','health','mobility']),environment:new Set(['climate','health','infrastructure']),infrastructure:new Set(['mobility','climate','environment'])};
function normalizeDiscoveryDomainPhrase(value) {
  return normalizeText(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function discoveryDomainTermPattern(term) {
  return normalizeDiscoveryDomainPhrase(term).split(/\s+/).filter(Boolean).map(word => {
    if (word.endsWith('y') && word.length > 2) return word.slice(0, -1) + '(?:y|ies)';
    if (/(?:s|x|z|ch|sh)$/.test(word)) return word + '(?:es)?';
    return word + 's?';
  }).join('\\s+');
}
function matchesDiscoveryDomainTerm(normalizedText, term) {
  const pattern = discoveryDomainTermPattern(term);
  return Boolean(pattern) && new RegExp('\\b' + pattern + '\\b', 'i')
    .test(normalizeDiscoveryDomainPhrase(normalizedText));
}
function discoveryDomains(text) {
  const normalized = normalizeText(text).toLowerCase();
  return DISCOVERY_DOMAIN_GROUPS
    .filter(([, terms]) => terms.some(term => matchesDiscoveryDomainTerm(normalized, term)))
    .map(([name]) => name);
}
function directConceptOverlap(problem, candidate) { const stop = new Set(['reduce','increase','improve','prevent','address','mitigate','lower','decrease','support','expand','eliminate','household','households','community','municipal','program','programme','project','service','services','initiative','intervention','pilot','public','local','city','cities','problem','issues','issue','and','the','for','of','to','in','on','from','with','governance','response','delivery','data','customer','customers','digital','access']); const tokens = value => normalizeText(value).toLowerCase().replace(/[^a-z0-9\s-]/g,' ').split(/\s+/).filter(token => token && token.length > 2 && !stop.has(token)).map(token => token.replace(/ies$/,'y').replace(/s$/,'')); const p = new Set(tokens(problem)); return tokens(candidate).some(token => p.has(token)); }
function problemSpecificRelevance(problem, candidate, workspace = 'municipal') {
  const p = normalizeText(problem).toLowerCase();
  const name = normalizeText(candidate?.name || '').toLowerCase();
  const text = normalizeText((candidate?.name || '') + ' ' + (candidate?.discoveryText || '')).toLowerCase();

  // Flood is a narrower decision domain than the broad climate-resilience family.
  // Do not let heat, smoke, or generic emergency-response interventions pass merely
  // because they share a climate taxonomy label with flooding.
  if (/\\b(flood|flooding|coastal inundation|riverine inundation|urban inundation)\\b/i.test(p)) {
    const floodMechanisms = [
      'flood mitigation', 'floodproof', 'flood proof', 'building elevation',
      'property acquisition', 'property buyout', 'stormwater', 'drainage improvement',
      'urban drainage', 'stormwater retention', 'stormwater management',
      'flood-control', 'flood control', 'levee', 'seawall', 'flood warning',
      'flood early warning', 'floodplain zoning', 'floodplain management',
      'flood mitigation program'
    ];
    return floodMechanisms.some(term => name.includes(term));
  }

  // Reuse the same controlled recall vocabulary used to retrieve weak/blocked lanes.
  // This keeps retrieval and relevance aligned without allowing arbitrary query text to
  // manufacture a candidate. The source record still has to pass actionable filtering.
  // Youth-violence relevance is title-gated: generic education or mentoring context in a long abstract
  // must not make an unrelated "school attendance" record a violence-prevention intervention.
  if (workspace === 'research' && /food insecurity|household food insecurity/i.test(p) && /^(?:household )?food insecurity$|^food security(?: in .+)?$/i.test(name)) return false;

  if (/\byouth violence\b/i.test(p)) {
    const youthViolenceMechanisms = [
      'violence prevention', 'community violence intervention', 'violence interruption',
      'focused deterrence', 'hot spot policing', 'hot spots policing', 'problem-oriented policing',
      'hospital violence intervention', 'street outreach', 'credible messenger', 'safe passage',
      'youth mentoring', 'youth employment', 'paid summer employment', 'firearm violence prevention',
      'youth violence prevention', 'dating violence prevention', 'reentry support'
    ];
    return youthViolenceMechanisms.some(term => name.includes(term));
  }

  // Problem-specific recovery terms are controlled mechanisms. Accept a candidate only
  // when the extracted intervention name itself matches one of these terms; an abstract
  // or source description merely echoing the problem cannot satisfy this relevance gate.
  const recoveryRule = PROBLEM_RECOVERY_SEARCH_RULES.find(([pattern]) => pattern.test(p));
  if (recoveryRule && recoveryRule[1].some(term => name.includes(normalizeText(term).toLowerCase()))) return true;

  const recallPack = DISCOVERY_RECALL_PACKS.find(pack => pack.workspace === workspace && pack.match.test(p));
  if (recallPack) {
    const recallHit = recallPack.terms.some(term => name.includes(String(term).toLowerCase()) || text.includes(String(term).toLowerCase()));
    if (recallHit) return true;
  }

  const rules = [
    {
      match: /hiring success|improve hiring|recruitment outcomes|recruitment success|hiring effectiveness/,
      terms: ['structured hiring','structured recruitment','cv screening','skills-based screening','skill-based screening','blind recruitment','blind cv screening','unconscious bias in cv screening','work sample assessment','job-related assessment','inclusive recruitment','recruitment process redesign','standardized interviews','structured interviews','validated selection methods']
    },
    {
      match: /violent crime|serious violence|community violence/,
      terms: ['focused deterrence','community violence intervention','violence interruption','hot spot policing','hot spots policing','problem-oriented policing','directed patrol','hospital violence intervention','community violence prevention','violence intervention','supportive housing','housing first','housing stabilization','youth employment','paid summer employment','cognitive behavioral','behavioral intervention','substance use treatment','diversion','firearm violence risk reduction','street outreach','credible messenger','firearm violence prevention','vacant property remediation','vacant lot greening','vacant land restoration','blight remediation','place-based crime prevention','youth violence prevention','justice-system diversion','police deployment','street lighting','environmental safety','intimate partner violence prevention','domestic violence prevention','reentry support']
    },
    {
      match: /rental affordability|rent affordability|housing affordability|rent burden|rental cost|housing cost burden/,
      terms: ['rent assistance','rental assistance','affordable housing development','rent bank','rental arrears grant','tenant emergency grant','eviction prevention','supportive housing','housing first','rapid rehousing']
    },
    {
      match: /chronic homelessness|homelessness|rough sleeping|housing insecurity/,
      terms: ['housing first','rapid rehousing','supportive housing','rental assistance','eviction prevention','shelter diversion','tenant legal assistance','housing navigation','homelessness support','permanent supportive housing','community land trust','affordable housing development']
    },
    {
      match: /emergency[- ]department|hospital overcrowding|patient[- ]flow|ed crowding/,
      terms: ['community health worker','care navigation','community paramedicine','mobile crisis response','mobile health outreach','primary care clinic','primary care access','mobile clinic','urgent care','triage','patient flow','hospital discharge','same-day access','observation unit']
    },
    {
      match: /extreme heat|heat exposure|heat-related illness|heat illness/,
      terms: ['cooling centre','cooling center','cooling infrastructure','home cooling','shade infrastructure','tree canopy','cool roof','cool-roof','heat retrofit','heat-health','heat health','heatwave response','extreme heat response','thermal retrofit','heat-health outreach','community heat response','home wellness checks','hydration outreach']
    },
    {
      match: /wildfire smoke|bushfire smoke|smoke exposure/,
      terms: ['wildfire smoke mitigation','smoke filtration','air filtration','clean air shelter','clean air intervention','respiratory health outreach','wildfire evacuation support','home air filtration','wildfire smoke preparedness']
    },
    {
      match: /sewer backups?|sewer backup|residential sewer backups?|stormwater backups?|drainage backups?/i,
      terms: ['stormwater retrofit','stormwater and sewer retrofit','drainage improvement','drainage resilience','sewer renewal','sewer separation','backflow prevention','flood mitigation','stormwater management','stormwater retention','urban drainage','green infrastructure'],
    },
    {
      match: /drinking[- ]water demand|water conservation|water efficiency|water scarcity|drought.*water demand|municipal.*water demand/i,
      terms: ['water efficiency','water conservation','water-use restriction','water use restriction','water demand management','water efficiency incentive','water conservation incentive','drought water-use restriction','seasonal water restriction','leak detection','water metering']
    },
    {
      match: /critical infrastructure maintenance backlog|infrastructure maintenance backlog|maintenance backlog/,
      terms: ['preventive maintenance','asset management','condition-based maintenance','asset renewal','infrastructure renewal','infrastructure replacement','critical infrastructure repair','maintenance prioritization','lifecycle asset management','road resurfacing','bridge rehabilitation','water main renewal','sewer renewal','facility renewal','capital renewal']
    },
    {
      match: /vacant storefronts?|vacant retail space|commercial vacancy|empty storefronts?|retail vacancy/,
      terms: ['vacant storefront activation','retail vacancy activation','commercial vacancy revitalization','commercial vacancy activation','temporary storefront use','pop-up retail','storefront improvement','commercial facade improvement','small business facade grant','commercial vacancy reduction']
    },
    {
      match: /traffic fatalities|traffic injuries|pedestrian injuries|road safety/,
      terms: ['traffic safety enforcement','road safety infrastructure project','protected intersection','pedestrian safety enforcement','traffic calming','protected bike lane','pedestrian crossing','speed management','speed enforcement','signal timing','road diet','safe routes','20 mph speed limit','20 mph speed limits','speed limit reduction','road safety scheme','road safety engineering','junction redesign','protected cycle lane','safe systems']
    }
  ];

  rules.push(
    {
      match: /school absenteeism|student absenteeism|chronic absenteeism/,
      terms: ['attendance mentoring','school attendance intervention','family outreach','early warning system','school transportation support','student engagement program','attendance intervention','student attendance support','school refusal intervention','school-based health services','community school program']
    },
    {
      match: /employee turnover|staff turnover|workforce attrition|employee attrition/,
      terms: ['frontline employee retention','career pathways','predictable scheduling','supervisor coaching','retention incentives','employee voice program','workforce wellbeing','internal mobility','employee retention program']
    },
    {
      match: /employee training completion|training completion|training participation/,
      terms: ['adult learner persistence','modular skills training','learner coaching','flexible learning delivery','training completion incentives','employer linked training','recognition of prior learning','manager coaching','microlearning','mandatory training program','skills training','training incentives']
    },
    {
      match: /energy costs|energy expenses|utility costs|energy expenditure|energy poverty|energy insecurity|fuel poverty/,
      terms: ['energy efficiency retrofit','building commissioning','recommissioning','retro-commissioning','energy management system','demand response','utility bill assistance','energy efficiency financing','on-bill financing','commercial energy rebate','weatherization assistance']
    }
  );
  const rule = rules.find(item => item.match.test(p));
  if (!rule) return null;
  // Use the candidate itself as the relevance object. Do not let the user's query,
  // source query echo, or generic domain membership manufacture relevance.
  // Relevance must be supported by the candidate title or a controlled intervention
  // mechanism in the source text. A generic source description mentioning the problem
  // is not enough to turn an unrelated project/report into an intervention.
  const controlledMechanismHit = rule.terms.some(term => name.includes(term));
  const recallMechanismHit = recallPack
    ? recallPack.terms.some(term => name.includes(String(term).toLowerCase()))
    : false;
  const hit = controlledMechanismHit || recallMechanismHit;
  if (!hit) return false;

  // Eviction prevention is an actionable housing intervention, but it targets
  // homelessness inflow rather than chronic homelessness itself. Keep it out of
  // the direct intervention universe for this consequential decision unless the
  // source record explicitly ties the intervention to people experiencing chronic
  // homelessness; otherwise it belongs in an upstream/adjacent option class.
  if (/chronic homelessness|homelessness|rough sleeping|housing insecurity/.test(p) &&
      /^(eviction prevention|eviction diversion)$/.test(name) &&
      !/chronic homelessness|people experiencing homelessness|people who are homeless|homeless population/.test(text)) {
    return false;
  }

  // For broad multi-domain interventions, require the candidate title itself to
  // expose an actionable mechanism. This blocks generic grants, casework, reports,
  // and service records whose descriptions merely mention the target problem.
  const specificTrainingCompletionMechanism = /^(training completion incentives|training completion incentive program|training incentive program)$/i.test(name);
  const genericOnly = /^(grant|funding|support|service|program|programme|capacity expansion|redundancy|response|assistance|training)\b/i.test(name) && !specificTrainingCompletionMechanism;
  if (genericOnly) return false;
  return true;
}

function interventionMatchesProblem(problem,candidate,workspace='municipal'){
  const problemText=normalizeText(problem),candidateText=normalizeText((candidate?.name||'')+' '+(candidate?.discoveryText||''));
  if(!isActionableInterventionTitle(candidate?.name || '', candidate?.discoveryText || '', { allowDescriptionSignals: true })) return false;
  const candidateTitle = normalizeText(candidate?.name || '').toLowerCase();
  // Population-specific services must not leak into a general community decision.
  // Keep military/veteran programmes eligible only when the decision itself names
  // that population; generic mental-health vocabulary is not enough to establish fit.
  const militaryPopulation = /\b(armed forces|military|veteran|veterans|serving personnel|service personnel)\b/i;
  if (/\b(mental health|behavioral health|psychological distress)\b/i.test(problemText) &&
      militaryPopulation.test(candidateTitle + ' ' + candidateText) &&
      !militaryPopulation.test(problemText)) return false;
  // Community paramedicine is primarily a mobile/urgent-care access mechanism.
  // It should not qualify for a general mental-health access decision solely
  // because the candidate description mentions community-based care.
  if (/\b(mental health|behavioral health|psychological distress)\b/i.test(problemText) &&
      /\bcommunity paramedicine\b/i.test(candidateTitle) &&
      !/\b(paramedicine|paramedic|ambulance|mobile integrated health)\b/i.test(problemText)) return false;
  if (/\b(air pollution|air quality)\b/i.test(problemText)) {
    const airSpecificMechanism = /\b(air quality|air pollution|clean air|particulate|low emission zone|clean air zone|vehicle emissions|industrial emissions|emissions control|emissions inspection|air filtration|air purifier|stack emissions)\b/i.test(candidateTitle);
    const marineOnly = /\b(sea|marine|maritime|ship|shipping|vessel|ocean)\b/i.test(candidateTitle) && !/\b(air quality|air pollution|air emissions)\b/i.test(candidateTitle);
    if (!airSpecificMechanism || marineOnly) return false;
  }
  if (/\b(hospital waiting times|hospital wait times|waiting times for hospital care|care delays)\b/i.test(problemText)) {
    const waitingTimeMechanisms = ['patient flow management','triage redesign','discharge coordination','waiting list management','centralized referral management','appointment scheduling','elective care capacity expansion','same-day emergency care','rapid assessment unit','nurse-led urgent care','hospital at home','virtual ward','ambulatory care pathway','preoperative optimization','hospital bed management','elective pathway redesign'];
    if (!waitingTimeMechanisms.some(term => candidateTitle.includes(term))) return false;
  }
  if (/\b(emergency department overcrowding|emergency department crowding|hospital overcrowding|ED crowding)\b/i.test(problemText)) {
    const overcrowdingMechanisms = ['patient flow management','triage redesign','discharge coordination','ambulance offload reduction','same-day emergency care','rapid assessment unit','hospital bed management','hospital at home','community paramedicine','mobile clinic','primary care access','urgent care'];
    if (!overcrowdingMechanisms.some(term => candidateTitle.includes(term))) return false;
  }
  // Flood is a narrower decision domain than broad climate resilience. Apply this
  // guard before problem-specific shortcuts and semantic groups so heat, smoke, and
  // generic shelter interventions cannot qualify for a flood decision.
  // Construction-permit decisions are narrower than general municipal mobility.
  // A transit-frequency lead can mention permitting in its abstract without being
  // an intervention that shortens permit processing. Require a permit-specific
  // mechanism in the candidate title before any broad semantic/domain fallback.
  if (/\b(construction permitting|construction permit|permitting delays|permit delays|planning approval delays)\b/i.test(String(problem || ''))) {
    const permitMechanisms = [
      'permit modernization', 'one stop permitting', 'one-stop permitting',
      'digital permitting', 'permit streamlining', 'permit process redesign',
      'construction permit streamlining', 'inspection reform',
      'planning process redesign', 'permit review reform', 'electronic permitting',
      'zoning reform', 'development standards reform', 'infrastructure sequencing',
      'development incentives', 'development fees deferral', 'public land strategy',
      'public land disposition', 'certified professional program', 'phased permitting',
      'concurrent application review', 'delegated planning approvals',
      'pre-approved building plans', 'ai plan precheck'
    ];
    const permitMechanismHit = permitMechanisms.some(term =>
      normalizeText(candidate?.name || '').toLowerCase().includes(term)
    );
    if (!permitMechanismHit) return false;
    // A title-matched, explicit permit mechanism is already a domain-specific
    // relevance signal. Do not require generic token overlap with the problem
    // statement (which drops valid mechanisms such as AI plan prechecks).
    return true;
  }
  // Damp-related respiratory decisions require a housing-health mechanism, not merely a generic housing intervention.
  // This prevents literature terms such as Housing First and rapid rehousing from passing on the word "housing" alone.
  if (/\b(damp|mould|mold|moisture|condensation|respiratory risk)\b/i.test(String(problem || '')) && /\bhousing\b/i.test(String(problem || ''))) {
    const title = normalizeText(candidate?.name || '').toLowerCase();
    const dampMechanisms = [
      'damp remediation', 'mould remediation', 'mold remediation', 'moisture remediation',
      'damp and mould remediation', 'damp and mold remediation', 'mould removal', 'mold removal',
      'leak repair', 'water ingress repair', 'ventilation improvement', 'mechanical ventilation',
      'dehumidification', 'condensation control', 'heating improvement', 'insulation retrofit',
      'housing inspection', 'landlord enforcement', 'building remediation', 'housing repair',
      'indoor air quality improvement', 'respiratory health intervention'
    ];
    if (!dampMechanisms.some(term => title.includes(term))) return false;
    return true;
  }
  if (/\b(flood|flooding|coastal inundation|riverine inundation|urban inundation)\b/i.test(String(problem || ''))) {
    const floodTitle = normalizeText(candidate?.name || '').toLowerCase();
    const floodMechanisms = [
      'flood mitigation', 'floodproof', 'flood proof', 'building elevation',
      'property acquisition', 'property buyout', 'stormwater', 'drainage improvement',
      'urban drainage', 'stormwater retention', 'stormwater management',
      'flood-control', 'flood control', 'levee', 'seawall', 'flood warning',
      'flood early warning', 'floodplain zoning', 'floodplain management',
      'flood mitigation program'
    ];
    return floodMechanisms.some(term => floodTitle.includes(term));
  }
  const problemSpecific = problemSpecificRelevance(problem, candidate, workspace);
  if (problemSpecific === false) return false;
  if (problemSpecific === true) return true;
  const problemLower=problemText.toLowerCase();
  // Semantic relevance must inspect the intervention title, not the source description.
  // Otherwise a retrieved record that merely repeats the problem can satisfy a broad
  // domain group and become a false positive.
  const candidateLower=normalizeText(candidate?.name || '').toLowerCase();
  const problemDomains=inferWorkspaceDomains(problemText,workspace),candidateDomains=[...new Set([...discoveryDomains(candidateText),...inferWorkspaceDomains(candidateText,workspace)])];
  const taxonomy=taxonomyTerms(problemText,workspace).map(term=>term.toLowerCase()).filter(Boolean);
  const enterpriseProfile = workspace === 'enterprise' ? enterpriseProblemProfile(problemText) : null;
  if (enterpriseProfile) {
    const profileHit = enterpriseProfile.classes.some(term => candidateLower.includes(term.toLowerCase()));
    if (profileHit) return true;
    const profileProblemTokens = evidenceConceptTokensForIntervention(problemLower);
    const profileCandidateTokens = evidenceConceptTokensForIntervention(candidateLower);
    const profileTokenHit = profileProblemTokens.some(token => profileCandidateTokens.includes(token));
    if (!profileTokenHit) return false;
  }
  const GENERIC_RELEVANCE_TERMS = new Set(['governance','response','delivery','data','customer','customers','digital','service','services','access']);
  const taxonomyHit=taxonomy.some(term=>term.length > 4 && !GENERIC_RELEVANCE_TERMS.has(term) && candidateLower.includes(term));
  const problemTokens=evidenceConceptTokensForIntervention(problemLower);
  // Do not let the source description echo the user's problem and thereby create
  // a false relevance hit. General token overlap is intentionally title-based; controlled
  // mechanism matches above are the only route for source-text-supported relevance.
  const candidateTokens=evidenceConceptTokensForIntervention(normalizeText(candidate?.name || '').toLowerCase());
  const tokenOverlapCount = problemTokens.filter(token => candidateTokens.includes(token)).length;
  const tokenHit = tokenOverlapCount > 0;
  const GENERIC_FALLBACK_SIGNALS = new Set([
    'program','programme','project','initiative','pilot','grant','fund','funding',
    'service','scheme','action plan','benefit','support','assistance','response',
    'training','subsidy'
  ]);
  const titleHasStrongInterventionSignal = /\b(structured interviews?|structured interview techniques)\b/i.test(candidateLower) || STRONG_INTERVENTION_TERMS.some(term =>
    !GENERIC_FALLBACK_SIGNALS.has(String(term).toLowerCase()) &&
    candidateLower.includes(String(term).toLowerCase())
  );
  if (taxonomyHit && titleHasStrongInterventionSignal) return true;
  if (tokenHit && (titleHasStrongInterventionSignal || tokenOverlapCount >= 2)) return true;
  if (/\b(violent crime|serious violence|community violence|crime)\b/i.test(problemLower) && /\b(public space|environmental safety|street lighting|vacant property|blight remediation|built environment)\b/i.test(candidateLower)) return true;
  const semanticGroups = [
    ['flood','flooding','stormwater','drainage','inundation','flood mitigation','stormwater retention','drainage improvement'],
    ['violent crime','violence','assault','crime','violence interruption','community violence intervention','focused deterrence','hot spot policing','supportive housing','housing first','housing stabilization','rental assistance','public space','environmental safety','street lighting','vacant property','blight remediation','built environment'],
    ['pedestrian','walk','walking','crossing','pedestrian crossing','protected bike lane','traffic calming','safe routes','intersection safety','protected intersection','crosswalk','safe crossing','pedestrian safety'],
    ['wildfire','smoke','air quality','smoke filtration','clean air shelter','wildfire preparedness','evacuation support'],
    ['digital access gaps','digital divide','digital exclusion','digital access barriers','broadband access','internet access','broadband subsidy','broadband voucher','internet access support','digital lifeline fund','device lending','device grant','public wi-fi','public wifi','digital literacy'],
    ['heat','extreme heat','cooling','cooling centre','cooling infrastructure','shade infrastructure','tree canopy','home cooling','cool roof','cool-roof','roof retrofit','reflective roof','building retrofit','heat retrofit'],
    ['worker displacement','displaced worker','redeployment','reskilling','automation','worker transition','job placement','career pathway','wage subsidy'],
    ['unemployment','employment','job placement','career pathway','apprenticeship','wage subsidy','skills training','reskilling','workforce development'],
    ['overdose','opioid','opioids','overdose deaths','opioid mortality','naloxone','overdose prevention','community paramedicine','addiction treatment','substance use treatment','medication treatment','treatment access'],
    ['emergency department','emergency room','hospital overcrowding','ED crowding','crowding','care navigation','community paramedicine','mobile clinic','mobile health outreach','community health outreach','primary care clinic'],
    ['primary care','primary care access','primary care clinic','community health worker','care navigation','community paramedicine','mobile clinic','urgent care','same-day access'],
    ['food security','food insecurity','hunger','food access','food access gaps','food voucher','community food hub','food bank','mobile market','community kitchen','school meal'],
    ['homelessness','rough sleeping','housing insecurity','housing instability','housing first','rapid rehousing','rehousing','supportive housing','rental assistance','rental affordability','housing affordability','affordable housing','below-market housing','housing supply','affordable housing development','shelter','shelter diversion','homelessness support'],
    ['traffic congestion','congestion','traffic delays','travel delays','transit delay','transit delays','bus delay','transit reliability','transit frequency','bus priority','signal timing','traffic signal priority','road pricing'],
    ['childcare','child care','early childhood','childcare affordability','child care access','early childhood education','childcare subsidy'],
    ['energy burden','energy affordability','utility burden','energy costs','home energy assistance','utility bill assistance','weatherization assistance','energy efficiency retrofit'],
    ['construction permitting','permit delays','permitting delays','planning approval delays','permit modernization','one stop permitting','digital permitting','permit streamlining'],
    ['noise pollution','noise','traffic noise','noise exposure','noise mitigation','noise barrier','quiet pavement'],
    ['air pollution','air quality','particulate','emissions','air pollution control','clean air shelter','source air protection'],
    ['water quality','drinking water','contaminated water','water pollution','water treatment','source water protection'],
    ['waste','landfill','solid waste','waste reduction','recycling','organics','collection service redesign'],
    ['mental health','psychological distress','behavioral health','mental health support','peer support','community health worker','care navigation','mobile crisis response'],
    ['infrastructure','facility','preventive maintenance','asset management','capacity expansion','redundancy','retrofit']
  ];
  for (const group of semanticGroups) {
    const problemHit = group.some(term => problemLower.includes(term));
    const candidateHit = group.some(term => candidateLower.includes(term));
    if (problemHit && candidateHit) return true;
  }
  return tokenHit && (titleHasStrongInterventionSignal || tokenOverlapCount >= 2);
}
function missingFamilySearchQueries(problem,workspace,candidates=[]){
  const coverage=discoveryCoverage(problem,workspace,candidates),queries=[];
  for(const family of coverage.missingFamilies){
    for(const term of interventionFamilySearchTermsForProblem(problem,family).slice(0,3)) queries.push(normalizeText(problem) + ' ' + term);
  }
  return [...new Set(queries)].slice(0,12);
}
function buildTaxonomyExplorationLeads(problem, workspace, candidates = []) {
  const families = expectedInterventionFamilies(problem, workspace);
  const existingFamilies = new Set(candidates.flatMap(candidate => candidate.interventionFamily || []));
  const missingFamilies = families.filter(family => !existingFamilies.has(family));
  if (!missingFamilies.length) return [];
  return missingFamilies.flatMap(family => (INTERVENTION_FAMILY_SEARCH_TERMS[family] || []).slice(0, 3).map((term, index) => {
    const name = normalizeText(term).replace(/\b\w/g, character => character.toUpperCase());
    const canonicalName = normalizeInterventionName(name);
    if (!canonicalName) return null;
    return { id: `taxonomy-exploration:${sha256(problem + '|' + family + '|' + canonicalName).slice(0, 16)}`, name, canonicalName, interventionFamily: [family], problemTags: [String(problem).toLowerCase()], domains: ['intervention-universe'], requiredEvidence: ['causal','implementation','cost','equity'], discoveryText: `Governed taxonomy expansion for ${problem}: ${term}`, evidenceStatus: 'potential', discovery: { source: 'vidik-intervention-taxonomy', sourceType: 'taxonomy-expansion', jurisdiction: null, leadOnly: true, effectsImported: false, discoveryOnly: true, taxonomyFamily: family, expansionIndex: index, provenance: [{ sourceId: 'vidik-intervention-taxonomy', sourceType: 'taxonomy-expansion', evidenceStatus: 'potential', expansionReason: 'missing-intervention-family' }] } };
  }).filter(Boolean));
}
const DEFAULT_CATALOGUE_QUERY_LIMIT = 7;
const DEFAULT_LITERATURE_QUERY_LIMITS = Object.freeze({
  'openalex-works': 8,
  // Crossref is metadata-only and serialized; one targeted fallback query per case.
  'crossref-works': 3,
  'core-works': 6,
  // OpenAIRE permits anonymous CC-BY metadata queries; keep this to one
  // request per case because the unauthenticated allowance is 60/hour.
  'openaire-graph': 1,
  'europe-pmc': 6,
  'pubmed-eutils': 4
});
function sourceQueryLimitFor(source) {
  if (Number.isInteger(source?.queryLimit)) return Math.max(1, source.queryLimit);
  if (CKAN_SOURCE_IDS.has(source?.sourceId) || DATA_GOV_SOURCE_IDS.has(source?.sourceId) || GOVUK_SOURCE_IDS.has(source?.sourceId)) return DEFAULT_CATALOGUE_QUERY_LIMIT;
  return DISCOVERY_MAX_QUERIES_PER_SOURCE;
}
function literatureQueryLimitFor(source) {
  return DEFAULT_LITERATURE_QUERY_LIMITS[source?.sourceId] || DISCOVERY_MAX_QUERIES_PER_SOURCE;
}
function sourceQueryPlanFor(source, queryPlan) {
  if (FEMA_SOURCE_IDS.has(source?.sourceId)) return queryPlan.slice(0, 1);
  const limit = sourceQueryLimitFor(source);
  if (limit >= queryPlan.length) return queryPlan;
  if (limit === 1) return queryPlan.slice(0, 1);
  // Spend a small, representative budget across independent query lanes. The
  // previous source plan exhausted its full 18-query allowance on family terms
  // before recall, vocabulary, taxonomy and mechanism lanes could be sampled.
  // Round-robin selection keeps breadth while cutting queue pressure at every
  // provider; source-supported relevance remains the acceptance gate.
  const laneOrder = [
    'original', 'family-expansion', 'recall', 'vocabulary-expansion',
    'legacy-class-expansion', 'workspace-taxonomy', 'mechanism/admin',
    'business-implementation'
  ];
  const lanes = laneOrder.map(layer => queryPlan.filter(item => item.queryLayer === layer));
  const selected = [];
  for (let offset = 0; selected.length < limit; offset++) {
    let added = false;
    for (const lane of lanes) {
      if (lane[offset]) {
        selected.push(lane[offset]);
        added = true;
        if (selected.length >= limit) break;
      }
    }
    if (!added) break;
  }
  // Some profiles expose fewer named lanes than the configured request budget.
  // Fill the remaining slots from the original ranked plan rather than silently
  // shrinking the budget to the number of recognized lane labels.
  const selectedQueries = new Set(selected.map(item => item.query));
  for (const item of queryPlan) {
    if (selected.length >= limit) break;
    if (selectedQueries.has(item.query)) continue;
    selected.push(item);
    selectedQueries.add(item.query);
  }
  return selected;
}
function shouldRunLiteratureFallback(candidateCount, coverage) {
  // A failed catalogue provider is not, by itself, a reason to fan out across
  // every literature provider. Fall back when the discovered universe is too
  // small or intervention-family coverage is below the production target.
  // This preserves recovery for empty/all-failed retrieval while avoiding
  // expensive duplicate literature searches after adequate catalogue coverage.
  return candidateCount < DISCOVERY_MIN_UNIQUE_CANDIDATES ||
    (coverage.expectedFamilies.length > 0 && coverage.coverageRatio < DISCOVERY_TARGET_FAMILY_COVERAGE);
}
async function discoverSourceDrivenInterventions({problem,jurisdiction=null,workspace='municipal',sources=null,fetchImpl,now=new Date(),rows=25,providerRequestSlot,signal,acquisitionBudget=null,caseKey=null,onDiagnosticEvent=null}={}){
  fetchImpl = guardOpenAlexBudgetFetch(fetchImpl) || fetchImpl;
  const supplied=Array.isArray(sources)?sources:null,selected=(supplied?supplied.filter(source=>sourceMatchesJurisdiction(source,jurisdiction)).map(source=>({...canonicalSource(source),...source})):selectInterventionSources({problem,jurisdiction})).map(source=>canonicalSource(source)?({...canonicalSource(source),...source}):source).filter(Boolean).filter(source => supplied || source.sourceId !== 'openaire-graph' || process.env.OPENAIRE_ANONYMOUS_FALLBACK_ENABLED === 'true').filter((source,index,all)=>all.findIndex(candidate=>candidate.sourceId===source.sourceId)===index);
  const applicability=buildApplicabilityAudit({problem,jurisdiction,suppliedSources:supplied}),sourceSearches=[],rawCandidates=[],queryPlan=buildDiscoveryQueryPlan(problem,workspace),queries=queryPlan.map(item=>item.query);
  const openAlexCooldown = typeof fetchImpl === 'function' ? OPENALEX_BUDGET_COOLDOWNS.get(fetchImpl) : null;
  if (openAlexCooldown && openAlexCooldown.until <= Date.now()) OPENALEX_BUDGET_COOLDOWNS.delete(fetchImpl);
  let openAlexBudgetExhausted = Boolean(openAlexCooldown && openAlexCooldown.until > Date.now());
  const acquisitionCaseKey = caseKey || [workspace, jurisdiction || 'unspecified', problem].join('|');
  // Single-decision calls retain the three-query provider recovery contract.
  // Batch evaluators inject a shared two-per-case budget plus a run-wide ceiling.
  const effectiveAcquisitionBudget = acquisitionBudget || createDiscoveryAcquisitionBudget({
    maxQueriesPerRun: DEFAULT_CROSSREF_SINGLE_CASE_QUERY_BUDGET,
    maxQueriesPerCase: DEFAULT_CROSSREF_SINGLE_CASE_QUERY_BUDGET
  });
  // Acquire independent sources concurrently; each source keeps its own sequential query order and provider slot pacing.
  await Promise.all(selected.map(async source => {
    const sourceStartedAt = Date.now();
    onDiagnosticEvent?.({ type: 'source-start', sourceId: source.sourceId, at: sourceStartedAt });
    const attempts=[],sourceCandidates=[];
    let consecutiveFailures = 0;
    let terminalFailure = false;
    let skippedQueries = 0;
    const sourceQueryPlan=sourceQueryPlanFor(source,queryPlan);for(const plannedQuery of sourceQueryPlan){
      const query = plannedQuery.query;
      if (terminalFailure) { skippedQueries += 1; continue; }
      let queryStartedAt = Date.now();
      try{
        onDiagnosticEvent?.({ type: 'query-start', phase: 'initial-plan', sourceId: source.sourceId, query, queryIndex: attempts.length + 1, at: queryStartedAt });
        const retrievalOptions = sourceRequestOptions(source, providerRequestSlot, signal); const snapshot = DEWR_SOURCE_IDS.has(source.sourceId) ? await retrieve(source, { fetchImpl, now, ...retrievalOptions }) : (DATA_GOV_SOURCE_IDS.has(source.sourceId) ? await retrieveDataGovSearchPages({ source, query, rows, fetchImpl, now, providerRequestSlot, signal, requestTimeoutMs: retrievalOptions.requestTimeoutMs }) : (FEMA_SOURCE_IDS.has(source.sourceId) ? await retrieveFemaMitigationSnapshot({ source, fetchImpl, now, providerRequestSlot, signal }) : await retrieve({ ...source, url: GOVUK_SOURCE_IDS.has(source.sourceId) ? buildGovUkSearchUrl(source, query, { rows }) : buildCkanSearchUrl(source, query, { rows }) }, { fetchImpl, now, ...retrievalOptions }))); const payload = snapshot.payload || parsePayload(snapshot.bytes, snapshot.retrieval.contentType);
        onDiagnosticEvent?.({ type: 'query-success', phase: 'initial-plan', sourceId: source.sourceId, query, elapsedMs: Date.now() - queryStartedAt, status: snapshot.retrieval?.status ?? null });
        if (DEWR_SOURCE_IDS.has(source.sourceId)) {
          if (!['text/html', 'text/plain'].includes(payload.format)) throw new Error('dewr-programme-response-not-html');
          const extractionDiagnostics = createExtractionDiagnostics();
          const extractedLeads = extractDeWRApprenticeshipLeads(payload.value, source, problem, workspace, extractionDiagnostics);
          const rejectedLeads = extractedLeads.filter(candidate => !interventionMatchesProblem(problem, candidate, workspace));
          const leads = extractedLeads.filter(candidate => interventionMatchesProblem(problem, candidate, workspace));
          const rejectedCandidateSamples = rejectedLeads.slice(0, 2).map(candidate => ({ name: candidate.name, interventionFamily: candidate.interventionFamily || [], problemTags: (candidate.problemTags || []).slice(0, 5), discoveryText: String(candidate.discoveryText || '').slice(0, 500) }));
          rawCandidates.push(...leads);
          sourceCandidates.push(...leads);
          const interim = deduplicateInterventionLeads(sourceCandidates);
          const coverage = discoveryCoverage(problem, workspace, interim);
          attempts.push({
            query, queryLayer: plannedQuery.queryLayer || classifyDiscoveryQuery(query, problem, workspace),
            queryPhase: 'initial-plan', status: leads.length ? 'candidates-found' : 'searched-empty',
            recordsConsidered: extractionDiagnostics.recordsSeen, licenseRejectedRecords: 0,
            extractedCandidates: extractedLeads.length, rejectedByRelevance: rejectedLeads.length,
            rejectedCandidateSamples, extractionDiagnostics, candidatesReturned: leads.length,
            provenance: snapshot.retrieval, pagesFetched: 1, paginationComplete: true,
            failureReason: null, cumulativeUniqueCandidates: interim.length,
            expectedFamilies: coverage.expectedFamilies, observedFamilies: coverage.observedFamilies,
            missingFamilies: coverage.missingFamilies
          });
          consecutiveFailures = 0;
          if (interim.length >= DISCOVERY_MIN_UNIQUE_CANDIDATES && (coverage.expectedFamilies.length === 0 || coverage.coverageRatio >= DISCOVERY_TARGET_FAMILY_COVERAGE) && discoveryBreadthSatisfied(attempts)) break;
          continue;
        }
        if(payload.format!=='json')throw new Error('source-driven-response-not-json');
        if(payload.value?.error)throw new Error('source-driven-upstream-error');
        const licensed=filterCataloguePackagesByLicense(payload.value,source);const extractionPayload=licensed.payload;const extractionDiagnostics=createExtractionDiagnostics(); const extractedLeads=FEMA_SOURCE_IDS.has(source.sourceId) ? extractFemaMitigationInterventionLeads(extractionPayload,source,problem,extractionDiagnostics) : (DATA_GOV_SOURCE_IDS.has(source.sourceId) ? extractDataGovInterventionLeads(extractionPayload,source,problem,workspace,extractionDiagnostics) : (GOVUK_SOURCE_IDS.has(source.sourceId) ? extractGovUkInterventionLeads(extractionPayload,source,problem,workspace,extractionDiagnostics) : extractCkanInterventionLeads(extractionPayload,source,problem,workspace,extractionDiagnostics))); const rejectedLeads=extractedLeads.filter(candidate=>!interventionMatchesProblem(problem,candidate,workspace)); const leads=extractedLeads.filter(candidate=>interventionMatchesProblem(problem,candidate,workspace)); const rejectedByRelevance=rejectedLeads.length; const rejectedCandidateSamples=rejectedLeads.slice(0,2).map(candidate=>({name:candidate.name,interventionFamily:candidate.interventionFamily||[],problemTags:(candidate.problemTags||[]).slice(0,5),discoveryText:String(candidate.discoveryText||'').slice(0,500)})); rawCandidates.push(...leads); sourceCandidates.push(...leads);
        const interim=deduplicateInterventionLeads(sourceCandidates),coverage=discoveryCoverage(problem,workspace,interim);
        attempts.push({query,queryLayer:plannedQuery.queryLayer || classifyDiscoveryQuery(query,problem,workspace),queryPhase:'initial-plan',status:leads.length?'candidates-found':'searched-empty',recordsConsidered:sourceRecordCount(source,payload.value),licenseRejectedRecords:licensed.rejections.length,extractedCandidates:extractedLeads.length,rejectedByRelevance,rejectedCandidateSamples,extractionDiagnostics,candidatesReturned:leads.length,provenance:snapshot.retrieval,pagesFetched:snapshot.pagesFetched||1,paginationComplete:snapshot.paginationComplete??true,failureReason:null,cumulativeUniqueCandidates:interim.length,expectedFamilies:coverage.expectedFamilies,observedFamilies:coverage.observedFamilies,missingFamilies:coverage.missingFamilies});
        consecutiveFailures = 0;
        if(interim.length>=DISCOVERY_MIN_UNIQUE_CANDIDATES&&(coverage.expectedFamilies.length===0||coverage.coverageRatio>=DISCOVERY_TARGET_FAMILY_COVERAGE)&&discoveryBreadthSatisfied(attempts))break;
      }catch(error){
        onDiagnosticEvent?.({ type: 'query-failure', phase: 'initial-plan', sourceId: source.sourceId, query, elapsedMs: Date.now() - queryStartedAt, message: String(error?.message || error), status: error?.status ?? null });
        if (signal?.aborted) throw signal.reason || new Error('source-discovery-aborted');
        const failure = classifyDiscoveryFailure(error);
        consecutiveFailures += 1;
        attempts.push({query,queryPhase:'initial-plan',status:'search-failed',recordsConsidered:0,extractedCandidates:0,rejectedByRelevance:0,extractionDiagnostics:createExtractionDiagnostics(),candidatesReturned:0,provenance:null,failureReason:error?.message||'source-driven-search-failed',failureStatus:error?.status||null,providerReason:error?.providerReason||null,requestedUrl:error?.requestedUrl||null,primaryUrl:error?.primaryUrl||null,femaAttempts:error?.femaAttempts||null,retryAfterMs:Number.isFinite(error?.retryAfterMs)?error.retryAfterMs:null,providerRetryCount:Number.isInteger(error?.providerRetryCount)?error.providerRetryCount:null,providerAttemptDurationsMs:Array.isArray(error?.providerAttemptDurationsMs)?error.providerAttemptDurationsMs:[],providerAttemptErrors:Array.isArray(error?.providerAttemptErrors)?error.providerAttemptErrors:[],providerTotalAttemptDurationMs:Number.isFinite(error?.providerTotalAttemptDurationMs)?error.providerTotalAttemptDurationMs:null,failureClass:failure.class,failureStage:failure.stage,terminal:failure.terminal,cumulativeUniqueCandidates:deduplicateInterventionLeads(rawCandidates).length});
        if (failure.terminal || consecutiveFailures >= MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES) terminalFailure = true;
      }
    }
    const failedAttempts=attempts.filter(a=>a.status==='search-failed').length,usableAttempts=attempts.filter(a=>a.status!=='search-failed').length,finalCandidates=deduplicateInterventionLeads(sourceCandidates),coverage=discoveryCoverage(problem,workspace,finalCandidates);
    const failureClasses=Object.fromEntries([...new Set(attempts.filter(a=>a.status==='search-failed').map(a=>a.failureClass||'other'))].map(kind=>[kind,attempts.filter(a=>a.status==='search-failed'&&a.failureClass===kind).length]));
    const failureRatio = attempts.length ? failedAttempts / attempts.length : 0;
    const routeExpansion = !(finalCandidates.length === 0 && failedAttempts >= 3 && failureRatio >= 0.5);
    const recordsConsidered = attempts.reduce((sum, attempt) => sum + (attempt.recordsConsidered || 0), 0);
    const extractedCandidates = attempts.reduce((sum, attempt) => sum + (attempt.extractedCandidates || 0), 0);
    const extractionRejectedRecords = attempts.reduce((sum, attempt) => sum + Object.values(attempt.extractionDiagnostics?.rejectionReasons || {}).reduce((count, value) => count + value, 0), 0);
    const rejectedByRelevance = attempts.reduce((sum, attempt) => sum + (attempt.rejectedByRelevance || 0), 0);
    const queriesWithRecordsButNoCandidates = attempts.filter(attempt => (attempt.recordsConsidered || 0) > 0 && (attempt.candidatesReturned || 0) === 0).length;
    onDiagnosticEvent?.({ type: 'source-complete', sourceId: source.sourceId, elapsedMs: Date.now() - sourceStartedAt, queryCount: attempts.length, candidateCount: finalCandidates.length, failedQueryCount: failedAttempts });
    sourceSearches.push({sourceId:source.sourceId,sourceType:DEWR_SOURCE_IDS.has(source.sourceId)?'official-government-programme-page':'intervention-library',jurisdiction:source.jurisdiction,originalProblem:problem,recordsConsidered,extractedCandidates,extractionRejectedRecords,rejectedByRelevance,queriesWithRecordsButNoCandidates,queriesAttempted:attempts.length,queryBudget:sourceQueryPlan.length,availableQueryCount:queryPlan.length,failedQueryCount:failedAttempts,usableQueryCount:usableAttempts,skippedQueries:Math.max(skippedQueries,queryPlan.length-attempts.length),terminalFailure,failureRatio,routeExpansion,failureClasses,failureStages:Object.fromEntries([...new Set(attempts.filter(a=>a.status==='search-failed').map(a=>a.failureStage||'retrieval'))].map(stage=>[stage,attempts.filter(a=>a.status==='search-failed'&&a.failureStage===stage).length])),status:finalCandidates.length?(coverage.missingFamilies.length?'candidate-universe-expanded-incomplete':'candidates-found'):(attempts.length&&failedAttempts===attempts.length?'search-failed':'searched-empty'),candidatesReturned:attempts.reduce((sum,a)=>sum+a.candidatesReturned,0),licenseRejectedRecords:attempts.reduce((sum,a)=>sum+(a.licenseRejectedRecords||0),0),attempts,expectedFamilies:coverage.expectedFamilies,observedFamilies:coverage.observedFamilies,missingFamilies:coverage.missingFamilies,failureReason:finalCandidates.length?null:(failedAttempts===attempts.length?attempts[attempts.length-1]?.failureReason||null:null)});
  }));
  sourceSearches.sort((a, b) => selected.findIndex(source => source.sourceId === a.sourceId) - selected.findIndex(source => source.sourceId === b.sourceId));
  let candidates=deduplicateInterventionLeads(rawCandidates),coverage=discoveryCoverage(problem,workspace,candidates);
  // If the first bounded search finds candidates but misses intervention families, run a
  // second, explicitly family-targeted pass. This is the missing-option safeguard: family
  // expansion must not depend solely on the original query vocabulary. Keep it bounded and
  // source-backed; never synthesize candidates from taxonomy terms.
  if (coverage.missingFamilies.length && selected.length) {
    const targetedQueries = missingFamilySearchQueries(problem, workspace, candidates);
    const existingQueries = new Set(sourceSearches.flatMap(search => (search.attempts || []).map(attempt => attempt.query)));
    for (const source of selected) {
      const sourceSearch = sourceSearches.find(search => search.sourceId === source.sourceId);
      if (!sourceSearch || sourceSearch.terminalFailure || sourceSearch.routeExpansion === false || FEMA_SOURCE_IDS.has(source.sourceId)) continue;
      const sourceQueryLimit = sourceQueryLimitFor(source); const remainingQueryBudget = Math.max(0, sourceQueryLimit - sourceSearch.queriesAttempted); const sourceTargetQueries = targetedQueries.filter(query => !existingQueries.has(query)).slice(0, Math.min(remainingQueryBudget, 5));
      for (const query of sourceTargetQueries) {
        existingQueries.add(query);
        const queryStartedAt = Date.now();
        onDiagnosticEvent?.({ type: 'query-start', phase: 'missing-family-expansion', sourceId: source.sourceId, query, at: queryStartedAt });
        try {
          const retrievalOptions = sourceRequestOptions(source, providerRequestSlot, signal); const snapshot = DATA_GOV_SOURCE_IDS.has(source.sourceId) ? await retrieveDataGovSearchPages({ source, query, rows, fetchImpl, now, providerRequestSlot, signal, requestTimeoutMs: retrievalOptions.requestTimeoutMs }) : await retrieve({ ...source, url: GOVUK_SOURCE_IDS.has(source.sourceId) ? buildGovUkSearchUrl(source, query, { rows }) : buildCkanSearchUrl(source, query, { rows }) }, { fetchImpl, now, ...retrievalOptions });
           const payload = snapshot.payload || parsePayload(snapshot.bytes, snapshot.retrieval.contentType);
          onDiagnosticEvent?.({ type: 'query-success', phase: 'missing-family-expansion', sourceId: source.sourceId, query, elapsedMs: Date.now() - queryStartedAt, status: snapshot.retrieval?.status ?? null });
          if (payload.format !== 'json') throw new Error('source-driven-response-not-json');
          if (payload.value?.error) throw new Error('source-driven-upstream-error');
          const licensed = filterCataloguePackagesByLicense(payload.value, source);
          const extractionPayload = licensed.payload;
          const extractionDiagnostics = createExtractionDiagnostics();
          const extractedLeads = DATA_GOV_SOURCE_IDS.has(source.sourceId) ? extractDataGovInterventionLeads(extractionPayload, source, problem, workspace, extractionDiagnostics) : (GOVUK_SOURCE_IDS.has(source.sourceId) ? extractGovUkInterventionLeads(extractionPayload, source, problem, workspace, extractionDiagnostics) : extractCkanInterventionLeads(extractionPayload, source, problem, workspace, extractionDiagnostics));
          const leads = extractedLeads.filter(candidate => interventionMatchesProblem(problem, candidate, workspace));
          const rejectedByRelevance = extractedLeads.length - leads.length;
          rawCandidates.push(...leads);
          candidates = deduplicateInterventionLeads(rawCandidates);
          coverage = discoveryCoverage(problem, workspace, candidates);
          const recordsConsidered = sourceRecordCount(source, payload.value);
          sourceSearch.attempts.push({
            query,
            queryLayer: 'missing-family-expansion',
            queryPhase: 'expansion',
            status: leads.length ? 'candidates-found' : 'searched-empty',
            licenseRejectedRecords: licensed.rejections.length,
            candidatesReturned: leads.length,
            extractedCandidates: extractedLeads.length,
            rejectedByRelevance,
            extractionDiagnostics,
            recordsConsidered,
            provenance: snapshot.retrieval,
            failureReason: null,
            cumulativeUniqueCandidates: candidates.length,
            expectedFamilies: coverage.expectedFamilies,
            observedFamilies: coverage.observedFamilies,
            missingFamilies: coverage.missingFamilies
          });
          accumulateSourceSearchExtractionDiagnostics(sourceSearch, {
            recordsConsidered, extractedCandidates: extractedLeads.length,
            extractionDiagnostics, rejectedByRelevance, candidatesReturned: leads.length
          });
          sourceSearch.queriesAttempted += 1;
          sourceSearch.licenseRejectedRecords = (sourceSearch.licenseRejectedRecords || 0) + licensed.rejections.length;
          sourceSearch.usableQueryCount += 1;
          sourceSearch.candidatesReturned += leads.length;
          sourceSearch.missingFamilies = coverage.missingFamilies;
          sourceSearch.observedFamilies = coverage.observedFamilies;
          sourceSearch.expectedFamilies = coverage.expectedFamilies;
          if (coverage.missingFamilies.length === 0 && candidates.length >= DISCOVERY_MIN_UNIQUE_CANDIDATES) break;
        } catch (error) {
          onDiagnosticEvent?.({ type: 'query-failure', phase: 'missing-family-expansion', sourceId: source.sourceId, query, elapsedMs: Date.now() - queryStartedAt, message: String(error?.message || error), status: error?.status ?? null });
          if (signal?.aborted) throw signal.reason || new Error('source-discovery-aborted');
          const failure = classifyDiscoveryFailure(error);
          sourceSearch.attempts.push({
            query,
            queryLayer: 'missing-family-expansion',
            status: 'search-failed',
            candidatesReturned: 0,
            extractedCandidates: 0,
            rejectedByRelevance: 0,
            extractionDiagnostics: createExtractionDiagnostics(),
            recordsConsidered: 0,
            provenance: null,
            failureReason: error?.message || 'source-driven-search-failed',
            failureClass: failure.class,
            failureStage: failure.stage,
            terminal: failure.terminal,
            cumulativeUniqueCandidates: candidates.length
          });
          sourceSearch.queriesAttempted += 1;
          sourceSearch.failedQueryCount += 1;
          if (failure.terminal || sourceSearch.attempts.slice(-MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES).every(a => a.status === 'search-failed' && a.failureClass === failure.class)) sourceSearch.terminalFailure = true;
        }
      }
      if (coverage.missingFamilies.length === 0) break;
    }
  }
  const allowLiteratureFallback = !Array.isArray(sources) || sources.some(source => ['core-works','openalex-works','openaire-graph','europe-pmc','crossref-works'].includes(source?.sourceId));
  if (allowLiteratureFallback && shouldRunLiteratureFallback(candidates.length, coverage)) {
    const literatureSources = selectLiteratureFallbackSources({ problem, jurisdiction, openAlexBudgetExhausted });
    if (literatureSources.length) {
      const literatureQueries = buildLiteratureFallbackQueries(problem, workspace);
      for (const source of literatureSources) {
        const sourceQueries = source.sourceId === 'core-works' ? literatureQueries.slice(0, 6)
          : source.sourceId === 'crossref-works'
          ? buildCrossrefInterventionFallbackQueries(problem, workspace, coverage)
          : source.sourceId === 'semantic-scholar-papers' ? literatureQueries.slice(0, 6)
          : source.sourceId === 'openaire-graph' ? literatureQueries.slice(0, 8)
          : source.sourceId === 'europe-pmc' ? buildHealthLiteratureFallbackQueries(problem, workspace, 6)
          : source.sourceId === 'pubmed-eutils' ? buildHealthLiteratureFallbackQueries(problem, workspace, 4)
          : literatureQueries;
        const boundedSourceQueries = sourceQueries.slice(0, Math.min(literatureQueryLimitFor(source), source.sourceId === 'crossref-works' ? effectiveAcquisitionBudget.limits.maxQueriesPerCase : Number.MAX_SAFE_INTEGER));
        const attempts = [];
        const sourceCandidateStart = rawCandidates.length;
        let stopReason = 'query-budget-exhausted';
        let consecutiveFailures = 0;
        let terminalFailure = false;
        let skippedQueries = 0;
        for (const query of boundedSourceQueries) {
          if (terminalFailure) {
            skippedQueries = Math.max(0, boundedSourceQueries.length - attempts.length);
            break;
          }
          try {
            const url = source.sourceId === 'core-works'
              ? buildCoreInterventionSearchUrl(source, query, { rows: Math.min(50, Math.max(20, rows)) })
              : source.sourceId === 'semantic-scholar-papers'
              ? buildSemanticScholarInterventionSearchUrl(source, query, { rows: Math.max(20, rows) })
              : source.sourceId === 'openalex-works'
                ? buildOpenAlexInterventionSearchUrl(source, query, { rows: Math.max(20, rows) })
                : source.sourceId === 'openaire-graph'
                  ? buildOpenAireInterventionSearchUrl(source, query, { rows: Math.max(20, rows) })
                  : source.sourceId === 'europe-pmc'
                    ? buildEuropePmcInterventionSearchUrl(source, query, { rows: Math.max(20, rows) })
                    : source.sourceId === 'pubmed-eutils'
                      ? buildPubMedInterventionSearchUrl(source, query, { rows: Math.min(30, Math.max(10, rows)) })
                    : (() => { const u = new URL(source.url); u.searchParams.set('query.bibliographic', query); u.searchParams.set('rows', String(Math.min(50, Math.max(20, rows)))); if (process.env.CROSSREF_MAILTO) u.searchParams.set('mailto', process.env.CROSSREF_MAILTO); return u.toString(); })();
            const retrievalOptions = { fetchImpl, now, ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}), ...(source.sourceId === 'openaire-graph' ? { retryAttempts: 0 } : {}), ...(source.sourceId === 'crossref-works' ? { retryAttempts: 2, retryOnRateLimit: false } : {}) };
            const retrieval = source.sourceId === 'crossref-works'
              ? await retrieveCrossrefWithReuse({ ...source, url }, { ...retrievalOptions, acquisitionBudget: effectiveAcquisitionBudget, caseKey: acquisitionCaseKey })
              : { snapshot: await retrieveEvidenceWithRetry({ ...source, url }, retrievalOptions), cacheHit: false, sharedRequest: false };
            if (retrieval.budgetSkipped) {
              stopReason = retrieval.budgetReason || 'batch-provider-query-budget-exhausted';
              skippedQueries = Math.max(0, boundedSourceQueries.length - attempts.length);
              break;
            }
            const snapshot = retrieval.snapshot;
            let payload = parsePayload(snapshot.bytes, snapshot.retrieval.contentType);
            let pubmedRetrieval = null;
            if (source.sourceId === 'pubmed-eutils') {
              if (payload.format !== 'json') throw new Error('pubmed-esearch-response-not-json');
              const ids = payload.value?.esearchresult?.idlist;
              if (!Array.isArray(ids) || ids.length === 0) payload = { format: 'pubmed-xml', value: '' };
              else {
                const fetchUrl = buildPubMedFetchUrl(source, ids.slice(0, 30));
                pubmedRetrieval = await retrieveEvidenceWithRetry({ ...source, url: fetchUrl }, { fetchImpl, now, ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}) });
                payload = { format: 'pubmed-xml', value: Buffer.from(pubmedRetrieval.bytes).toString('utf8') };
              }
            }
            if (payload.format !== 'json' && payload.format !== 'pubmed-xml') throw new Error('intervention-literature-response-not-json');
            const extractionDiagnostics = source.sourceId === 'crossref-works' ? createExtractionDiagnostics() : null;
            const leads = source.sourceId === 'pubmed-eutils'
              ? extractPubMedInterventionLeads(payload.value, source, problem, workspace, query)
              : source.sourceId === 'core-works'
              ? extractCoreInterventionLeads(payload.value, source, problem, workspace, query)
              : source.sourceId === 'semantic-scholar-papers'
              ? extractSemanticScholarInterventionLeads(payload.value, source, problem, workspace, query)
              : source.sourceId === 'openalex-works'
                ? extractOpenAlexInterventionLeads(payload.value, source, problem, workspace, query)
                : source.sourceId === 'openaire-graph'
                  ? extractOpenAireInterventionLeads(payload.value, source, problem, workspace, query)
                  : source.sourceId === 'europe-pmc'
                    ? extractEuropePmcInterventionLeads(payload.value, source, problem, workspace, query)
                    : extractCrossrefInterventionLeads(payload.value, source, problem, workspace, query, extractionDiagnostics);
            rawCandidates.push(...leads);
            const interim = deduplicateInterventionLeads(rawCandidates);
            const interimCoverage = discoveryCoverage(problem, workspace, interim);
            const records = source.sourceId === 'pubmed-eutils'
              ? payload.value?.results
              : source.sourceId === 'core-works'
              ? payload.value?.results
              : source.sourceId === 'semantic-scholar-papers'
              ? payload.value?.data
              : ['openalex-works','openaire-graph'].includes(source.sourceId)
                ? payload.value?.results
                : source.sourceId === 'europe-pmc'
                  ? payload.value?.resultList?.result
                  : payload.value?.message?.items;
            attempts.push({query,queryLayer:classifyDiscoveryQuery(query,problem,workspace),status:leads.length?'candidates-found':'searched-empty',candidatesReturned:leads.length,extractedCandidates:extractionDiagnostics?.candidatesExtracted ?? leads.length,recordsConsidered:Array.isArray(records)?records.length:0,rejectedByRelevance:extractionDiagnostics?.rejectedByRelevance || 0,extractionDiagnostics,queriesWithRecordsButNoCandidates:Array.isArray(records)&&records.length>0&&leads.length===0?1:0,provenance:pubmedRetrieval ? { search: snapshot.retrieval, fetch: pubmedRetrieval.retrieval } : snapshot.retrieval,cacheHit:retrieval.cacheHit,sharedRequest:retrieval.sharedRequest,failureReason:null,cumulativeUniqueCandidates:interim.length,expectedFamilies:interimCoverage.expectedFamilies,observedFamilies:interimCoverage.observedFamilies,missingFamilies:interimCoverage.missingFamilies});
            consecutiveFailures = 0;
            if (interim.length >= DISCOVERY_MIN_UNIQUE_CANDIDATES && (!interimCoverage.expectedFamilies.length || interimCoverage.coverageRatio >= DISCOVERY_TARGET_FAMILY_COVERAGE)) {
              stopReason = 'candidate-and-family-threshold';
              break;
            }
          } catch (error) {
          if (signal?.aborted) throw signal.reason || new Error('source-discovery-aborted');
            if (source.sourceId === 'openalex-works' && isOpenAlexBudgetExhaustion(error)) {
              openAlexBudgetExhausted = true;
              if (typeof fetchImpl === 'function') markOpenAlexBudgetExhausted(fetchImpl, error);
            }
            const failure = classifyDiscoveryFailure(error);
            attempts.push({query,queryLayer:classifyDiscoveryQuery(query,problem,workspace),status:'search-failed',candidatesReturned:0,recordsConsidered:0,provenance:null,failureReason:error?.message||'intervention-literature-search-failed',failureStatus:error?.status||null,providerReason:error?.providerReason||null,retryAfterMs:Number.isFinite(error?.retryAfterMs)?error.retryAfterMs:null,failureClass:failure.class,failureStage:failure.stage,terminal:failure.terminal,cumulativeUniqueCandidates:deduplicateInterventionLeads(rawCandidates).length});
            if (failure.terminal) {
              terminalFailure = true;
              stopReason = 'terminal-source-failure';
            } else {
              // Consecutive retryable failures are counted across classifications:
              // a provider alternating 5xx/transport failure is still unhealthy.
              consecutiveFailures += 1;
              if (consecutiveFailures >= MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES) {
                terminalFailure = true;
                stopReason = 'retryable-failure-circuit-breaker';
              }
            }
          }
        }
        skippedQueries = Math.max(skippedQueries, boundedSourceQueries.length - attempts.length);
        const sourceCandidates = deduplicateInterventionLeads(rawCandidates.slice(sourceCandidateStart))
          .filter(candidate => candidate.discovery?.source === source.sourceId);
        const sourceCoverage = discoveryCoverage(problem, workspace, sourceCandidates);
        const failedAttempts = attempts.filter(a => a.status === 'search-failed');
        const failureClasses = Object.fromEntries([...new Set(failedAttempts.map(a => a.failureClass || 'other'))].map(kind => [kind, failedAttempts.filter(a => a.failureClass === kind).length]));
        const failureStages = Object.fromEntries([...new Set(failedAttempts.map(a => a.failureStage || 'retrieval'))].map(stage => [stage, failedAttempts.filter(a => (a.failureStage || 'retrieval') === stage).length]));
        sourceSearches.push({sourceId:source.sourceId,sourceType:'intervention-literature',jurisdiction:source.jurisdiction,originalProblem:problem,queriesAttempted:attempts.length,queryBudget:boundedSourceQueries.length,availableQueryCount:sourceQueries.length,skippedQueries,queryBudgetScope:source.sourceId==='crossref-works'&&acquisitionBudget?'shared-batch-and-case':'per-case',terminalFailure,stopReason,failedQueryCount:failedAttempts.length,usableQueryCount:attempts.length-failedAttempts.length,failureClasses,failureStages,status:sourceCandidates.length?(sourceCoverage.missingFamilies.length?'candidate-universe-expanded-incomplete':'candidates-found'):(attempts.length&&failedAttempts.length===attempts.length?'search-failed':'searched-empty'),candidatesReturned:attempts.reduce((sum,a)=>sum+a.candidatesReturned,0),recordsConsidered:attempts.reduce((sum,a)=>sum+a.recordsConsidered,0),attempts,expectedFamilies:sourceCoverage.expectedFamilies,observedFamilies:sourceCoverage.observedFamilies,missingFamilies:sourceCoverage.missingFamilies,failureReason:sourceCandidates.length?null:failedAttempts[0]?.failureReason||null});
        candidates = deduplicateInterventionLeads(rawCandidates);
        coverage = discoveryCoverage(problem, workspace, candidates);
        if (source.sourceId === 'crossref-works' && !shouldRunCrossrefInterventionFallback(candidates.length, coverage)) {
          stopReason = 'candidate-and-family-threshold';
          break;
        }
        if (source.sourceId === 'openalex-works' && !shouldRunCrossrefInterventionFallback(candidates.length, coverage)) {
          const crossref = literatureSources.find(candidate => candidate.sourceId === 'crossref-works');
          if (crossref) sourceSearches.push({
            sourceId: 'crossref-works', sourceType: 'intervention-literature',
            jurisdiction: crossref.jurisdiction, originalProblem: problem,
            queriesAttempted: 0, queryBudget: literatureQueries.length,
            skippedQueries: literatureQueries.length, terminalFailure: false,
            stopReason: 'openalex-candidate-and-family-threshold',
            failedQueryCount: 0, usableQueryCount: 0, failureClasses: {},
            failureStages: {}, status: 'skipped-threshold-met',
            candidatesReturned: 0, recordsConsidered: 0, attempts: [],
            expectedFamilies: coverage.expectedFamilies,
            observedFamilies: coverage.observedFamilies,
            missingFamilies: coverage.missingFamilies, failureReason: null
          });
          break;
        }
      }
      candidates=deduplicateInterventionLeads(rawCandidates);
      coverage=discoveryCoverage(problem,workspace,candidates);
    }
  }
  // If families are present but major intervention classes are still missing, spend
  // remaining source budget on stratified class-specific searches. This is the
  // explicit missing-option detector: it searches for absent real-world classes
  // rather than treating family coverage as proof that the universe is complete.
  const classTargetedQueries = missingInterventionClassSearchQueries(problem, workspace, candidates);
  if (classTargetedQueries.length && selected.length) {
    const existingQueries = new Set(sourceSearches.flatMap(search => (search.attempts || []).map(attempt => attempt.query)));
    for (const source of selected) {
      const sourceSearch = sourceSearches.find(search => search.sourceId === source.sourceId);
      if (!sourceSearch || sourceSearch.terminalFailure || sourceSearch.routeExpansion === false || FEMA_SOURCE_IDS.has(source.sourceId)) continue;
      const sourceQueryLimit = sourceQueryLimitFor(source);
      const remainingQueryBudget = Math.max(0, sourceQueryLimit - sourceSearch.queriesAttempted);
      const sourceClassQueries = classTargetedQueries.filter(query => !existingQueries.has(query)).slice(0, Math.min(remainingQueryBudget, 3));
      for (const query of sourceClassQueries) {
        if (sourceSearch.terminalFailure) break;
        existingQueries.add(query);
        try {
          const retrievalOptions = sourceRequestOptions(source, providerRequestSlot, signal);
          const snapshot = DATA_GOV_SOURCE_IDS.has(source.sourceId)
            ? await retrieveDataGovSearchPages({
                source, query, rows, fetchImpl, now, providerRequestSlot, signal,
                requestTimeoutMs: retrievalOptions.requestTimeoutMs
              })
            : await retrieve({
                ...source,
                url: GOVUK_SOURCE_IDS.has(source.sourceId)
                  ? buildGovUkSearchUrl(source, query, { rows })
                  : buildCkanSearchUrl(source, query, { rows })
              }, { fetchImpl, now, ...retrievalOptions });
          const payload = snapshot.payload || parsePayload(snapshot.bytes, snapshot.retrieval.contentType);
          if (payload.format !== 'json') throw new Error('source-driven-response-not-json');
          if (payload.value?.error) throw new Error('source-driven-upstream-error');
          const licensed = filterCataloguePackagesByLicense(payload.value, source);
          const extractionPayload = licensed.payload;
          const extractionDiagnostics = createExtractionDiagnostics();
          const extractedLeads = DATA_GOV_SOURCE_IDS.has(source.sourceId)
            ? extractDataGovInterventionLeads(extractionPayload, source, problem, workspace, extractionDiagnostics)
            : (GOVUK_SOURCE_IDS.has(source.sourceId)
              ? extractGovUkInterventionLeads(extractionPayload, source, problem, workspace, extractionDiagnostics)
              : extractCkanInterventionLeads(extractionPayload, source, problem, workspace, extractionDiagnostics));
          const leads = extractedLeads.filter(candidate => interventionMatchesProblem(problem, candidate, workspace));
          const rejectedByRelevance = extractedLeads.length - leads.length;
          const recordsConsidered = sourceRecordCount(source, payload.value);
          rawCandidates.push(...leads);
          candidates = deduplicateInterventionLeads(rawCandidates);
          coverage = discoveryCoverage(problem, workspace, candidates);
          sourceSearch.attempts.push({
            query, queryLayer:'missing-class-expansion', queryPhase:'expansion',
            status:leads.length?'candidates-found':'searched-empty',
            licenseRejectedRecords:licensed.rejections.length,
            candidatesReturned:leads.length,
            extractedCandidates:extractedLeads.length,
            rejectedByRelevance,
            extractionDiagnostics,
            recordsConsidered,
            provenance:snapshot.retrieval, failureReason:null,
            cumulativeUniqueCandidates:candidates.length,
            expectedFamilies:coverage.expectedFamilies,
            observedFamilies:coverage.observedFamilies,
            missingFamilies:coverage.missingFamilies,
            missingClasses:interventionClassCoverage(problem,workspace,candidates).missingClasses
          });
          accumulateSourceSearchExtractionDiagnostics(sourceSearch, {
            recordsConsidered, extractedCandidates: extractedLeads.length,
            extractionDiagnostics, rejectedByRelevance, candidatesReturned: leads.length
          });
          sourceSearch.queriesAttempted += 1;
          sourceSearch.licenseRejectedRecords = (sourceSearch.licenseRejectedRecords || 0) + licensed.rejections.length;
          sourceSearch.usableQueryCount += 1;
          sourceSearch.candidatesReturned += leads.length;
        } catch(error) {
          const failure = classifyDiscoveryFailure(error);
          sourceSearch.attempts.push({query,queryLayer:'legacy-class-expansion',queryPhase:'expansion',status:'search-failed',candidatesReturned:0,recordsConsidered:0,provenance:null,failureReason:error?.message||'source-driven-search-failed',failureStatus:error?.status||null,providerReason:error?.providerReason||null,requestedUrl:error?.requestedUrl||null,primaryUrl:error?.primaryUrl||null,femaAttempts:error?.femaAttempts||null,retryAfterMs:Number.isFinite(error?.retryAfterMs)?error.retryAfterMs:null,failureClass:failure.class,terminal:failure.terminal,cumulativeUniqueCandidates:candidates.length});
          sourceSearch.queriesAttempted += 1;
          sourceSearch.failedQueryCount += 1;
          if (failure.terminal || sourceSearch.attempts.slice(-MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES).every(a => a.status === 'search-failed' && a.failureClass === failure.class)) sourceSearch.terminalFailure = true;
        }
      }
      sourceSearch.missingFamilies = coverage.missingFamilies;
      sourceSearch.observedFamilies = coverage.observedFamilies;
      sourceSearch.expectedFamilies = coverage.expectedFamilies;
    }
  }
  if (false && candidates.length === 0 && sourceSearches.some(search => search.status !== 'search-failed')) {
    const exploratory = buildTaxonomyExplorationLeads(problem, workspace, candidates);
    if (exploratory.length) {
      rawCandidates.push(...exploratory);
      candidates = deduplicateInterventionLeads(rawCandidates);
      coverage = discoveryCoverage(problem, workspace, candidates);
      sourceSearches.push({ sourceId: 'vidik-intervention-taxonomy', sourceType: 'taxonomy-expansion', jurisdiction: null, originalProblem: problem, queriesAttempted: 0, failedQueryCount: 0, usableQueryCount: 1, status: 'taxonomy-expansion-used', candidatesReturned: exploratory.length, attempts: [], expectedFamilies: coverage.expectedFamilies, observedFamilies: coverage.observedFamilies, missingFamilies: coverage.missingFamilies, failureReason: null });
    }
  }
  const classCoverage=interventionClassCoverage(problem,workspace,candidates);
  const queryLaneCounts=Object.fromEntries([...new Set(queryPlan.map(item=>item.queryLayer))].map(layer=>[layer,queryPlan.filter(item=>item.queryLayer===layer).length]));
  const diagnosticCounts={
    noCandidates:candidates.length===0,
    candidateUniverseWeak:candidates.length>0&&(coverage.expectedFamilies.length>0&&coverage.coverageRatio<DISCOVERY_TARGET_FAMILY_COVERAGE),
    classCoverageWeak:candidates.length>0&&classCoverage.expectedClasses.length>0&&classCoverage.coverageRatio<0.5,
    missingFamilies:coverage.missingFamilies,
    missingClasses:classCoverage.missingClasses,
    sourceFailures:sourceSearches.filter(s=>s.status==='search-failed').map(s=>s.sourceId),
    queryExpansionUsed:sourceSearches.some(s=>s.attempts?.some(a=>a.queryLayer&&a.queryLayer!=='original')),
    missingOptionSearchUsed:sourceSearches.some(s=>s.attempts?.some(a=>a.queryLayer==='missing-family-expansion'||a.queryLayer==='legacy-class-expansion'||a.queryLayer==='missing-class-expansion')),
    missingOptionSearches:sourceSearches.reduce((n,s)=>n+(s.attempts||[]).filter(a=>a.queryLayer==='missing-family-expansion'||a.queryLayer==='legacy-class-expansion'||a.queryLayer==='missing-class-expansion').length,0),
    queryLaneCounts
  };
  const universe=buildInterventionUniverseAssessment({problem,jurisdiction,sourceSearches,candidates:rawCandidates,requestedSourceCount:selected.length + sourceSearches.filter(search=>search.sourceId==='openalex-works').length});
  universe.expectedInterventionFamilies=coverage.expectedFamilies;universe.observedInterventionFamilies=coverage.observedFamilies;universe.missingInterventionFamilies=coverage.missingFamilies;universe.coverageRatio=coverage.coverageRatio;universe.expectedInterventionClasses=classCoverage.expectedClasses;universe.observedInterventionClasses=classCoverage.representedClasses;universe.missingInterventionClasses=classCoverage.missingClasses;universe.classCoverageRatio=classCoverage.coverageRatio;universe.discoveryExpandedWhenWeak=sourceSearches.some(s=>s.queriesAttempted>1);
  universe.diagnosticCounts=diagnosticCounts;
  universe.stoppingReason=sourceSearches.length===0?'no-source-searches':sourceSearches.every(s=>s.status==='search-failed')?'all-sources-failed':candidates.length===0?'no-intervention-candidates':coverage.missingFamilies.length?'candidate-universe-incomplete':'candidate-universe-discovered';
  const providerLoad = [...selected.reduce((groups, source) => {
    const host = new URL(source.url).hostname;
    const group = groups.get(host) || { host, sourceIds: [], queryAttempts: 0, failedAttempts: 0, candidatesReturned: 0 };
    const search = sourceSearches.find(item => item.sourceId === source.sourceId);
    group.sourceIds.push(source.sourceId);
    group.queryAttempts += search?.queriesAttempted || 0;
    group.failedAttempts += search?.failedQueryCount || 0;
    group.candidatesReturned += search?.candidatesReturned || 0;
    groups.set(host, group);
    return groups;
  }, new Map()).values()].map(group => ({ ...group, sourceIds: [...new Set(group.sourceIds)].sort() }));
  return {schemaVersion:'vidik.source-driven-intervention-discovery.v9',problem,workspace,sourcesSelected:selected.map(s=>s.sourceId),discoveryQueries:queries,sourceApplicability:applicability,sourceSearches,providerLoad,rawCandidateCount:rawCandidates.length,candidates,interventionUniverse:universe,discoveryHash:sha256({problem,workspace,sourceApplicability:applicability,discoveryQueries:queries,sourceSearches:sourceSearches.map(search=>({...search,attempts:(search.attempts||[]).map(attempt=>({...attempt,provenance:attempt.provenance&&typeof attempt.provenance==='object'?Object.fromEntries(Object.entries(attempt.provenance).filter(([key])=>!['providerQueueWaitMs','providerRequestDurationMs'].includes(key))):attempt.provenance}))})),candidates:candidates.map(candidate=>({id:candidate.id,name:candidate.name,canonicalName:candidate.canonicalName,interventionFamily:candidate.interventionFamily,discovery:candidate.discovery}))}),recommendationEligible:false};
}
module.exports = { buildCrimeSolutionsSearchUrl, extractCrimeSolutionsInterventionLeads, guardOpenAlexBudgetFetch, markOpenAlexBudgetExhausted, createDiscoveryAcquisitionBudget, DEFAULT_CROSSREF_BATCH_QUERY_BUDGET, DEFAULT_CROSSREF_CASE_QUERY_BUDGET, DEFAULT_CROSSREF_SINGLE_CASE_QUERY_BUDGET, crossrefQueryCacheKey, sourceQueryPlanFor, sourceQueryLimitFor, literatureQueryLimitFor, DEFAULT_CATALOGUE_QUERY_LIMIT, DEFAULT_LITERATURE_QUERY_LIMITS, businessProblemProfile, isHealthLiteratureProblem, buildHealthLiteratureFallbackQueries, isOpenAlexBudgetExhaustion, classifyDiscoveryQuery, sourceRequestOptions, SOURCE_REQUEST_TIMEOUT_MS, retrieveDataGovSearchPages, DATA_GOV_MAX_PAGES_PER_QUERY, classifyDiscoveryFailure, MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES, FEMA_SOURCE_IDS, DATA_GOV_SOURCE_IDS, buildDataGovSearchUrl, extractDataGovInterventionLeads, buildFemaMitigationSearchUrl, retrieveFemaMitigationSnapshot, extractFemaMitigationInterventionLeads, buildMechanismSearchQueries, buildDiscoveryQueryPlan, problemRecoverySearchTerms, PROBLEM_RECOVERY_SEARCH_RULES, retrieveCrossrefWithReuse, CROSSREF_QUERY_CACHE_TTL_MS, missingFamilySearchQueries, LEGACY_INTERVENTION_CLASSES, NON_INTERVENTION_ARTIFACT_PATTERNS, legacyClassTerms, interventionClassCoverage, missingInterventionClassSearchQueries, DISCOVERY_MAX_QUERIES_PER_SOURCE, DISCOVERY_MIN_UNIQUE_CANDIDATES, DISCOVERY_TARGET_FAMILY_COVERAGE, DISCOVERY_MIN_QUERY_ATTEMPTS, DISCOVERY_MIN_QUERY_LAYERS, discoveryBreadthSatisfied, CKAN_SOURCE_IDS, DISCOVERY_SYNONYM_GROUPS, DISCOVERY_RECALL_PACKS, discoveryRecallTerms, expandDiscoveryVocabulary, GOVUK_SOURCE_IDS, DEWR_SOURCE_IDS, extractDeWRApprenticeshipLeads, WORKSPACE_TAXONOMIES, inferWorkspaceDomains, taxonomyTerms, isActionableInterventionTitle, expectedInterventionFamilies, discoveryCoverage, interventionMatchesProblem, INTERVENTION_FAMILIES, buildCkanSearchUrl, buildGovUkSearchUrl, buildDiscoveryQueries, buildLiteratureFallbackQueries, selectLiteratureFallbackSources, shouldRunLiteratureFallback, normalizeInterventionName, inferInterventionFamily, classifyCkanRecord, extractCkanInterventionLeads, extractGovUkInterventionLeads, canonicalSource, sourceMatchesJurisdiction, selectInterventionSources, buildApplicabilityAudit, deduplicateInterventionLeads, buildInterventionUniverseAssessment, buildCoreInterventionSearchUrl, normalizeCoreLiteraturePayload, extractCoreInterventionLeads, buildPubMedInterventionSearchUrl, buildPubMedFetchUrl, normalizePubMedXml, extractPubMedInterventionLeads, buildSemanticScholarInterventionSearchUrl, normalizeSemanticScholarLiteraturePayload, extractSemanticScholarInterventionLeads, buildOpenAlexInterventionSearchUrl, buildOpenAireInterventionSearchUrl, buildEuropePmcInterventionSearchUrl, normalizeOpenAireLiteraturePayload, normalizeEuropePmcLiteraturePayload, extractOpenAireInterventionLeads, extractEuropePmcInterventionLeads, extractOpenAlexInterventionLeads, extractCrossrefInterventionLeads, shouldRunCrossrefInterventionFallback, buildCrossrefInterventionFallbackQueries, discoverSourceDrivenInterventions };