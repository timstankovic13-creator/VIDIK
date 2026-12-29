'use strict';

const { buildNextWaveDiscoveryPlans } = require('./next-wave-discovery-streams');
const { discoverSourceDrivenInterventions, buildDiscoveryQueryPlan } = require('../../js/source-driven-intervention-discovery');
const { retrieveEvidenceWithRetry } = require('../../js/source-driven-evidence-discovery');
const { parsePayload } = require('../../js/data-acquisition');
const { SOURCE_REGISTRY } = require('../../js/source-registry');
const { buildEvidenceSearchUrl } = require('../../js/source-driven-evidence-discovery');
const { classifyCatalogueRecord, summarizeCandidateRecordTypes } = require('./candidate-quality');

function stableName(candidate) {
  return String(candidate.canonicalName || candidate.name || '').trim().toLowerCase();
}


function classifyArmOutcome(attempts = [], candidates = []) {
  const failed = attempts.filter(item => item.status === 'search-failed').length;
  if (!attempts.length) return 'planned-not-executed';
  if (failed === attempts.length) return 'provider-failed';
  if (failed > 0) return 'completed-with-provider-failures';
  if (candidates.length) return 'completed-with-candidates';
  return 'executed-empty';
}

function classifyResponseBody(body) {
  const text = String(body || '').toLowerCase();
  if (/conflict/.test(text)) return 'conflict';
  if (/too many requests|rate.?limit/.test(text)) return 'rate-limit';
  if (/cloudflare|bad gateway|gateway timeout|upstream/.test(text)) return 'upstream-gateway';
  if (/access denied|forbidden|captcha/.test(text)) return 'access-control';
  if (/not found/.test(text)) return 'not-found';
  return text ? 'nonempty-unclassified' : null;
}

function createDiagnosticFetch(fetchImpl, diagnostics) {
  return async function diagnosticFetch(input, init = {}) {
    const startedAt = Date.now();
    let request;
    try {
      const parsed = new URL(String(input));
      request = { origin: parsed.origin, pathname: parsed.pathname, queryKeys: [...parsed.searchParams.keys()].sort() };
    } catch (_) {
      request = { origin: null, pathname: null, queryKeys: [] };
    }
    let response;
    try {
      response = await fetchImpl(input, init);
    } catch (error) {
      // Network-level failures have no HTTP response. Preserve a safe diagnostic
      // without serializing arbitrary error messages, which may contain request data.
      diagnostics.push({
        ...request,
        status: null,
        contentType: null,
        retryAfter: null,
        requestId: null,
        elapsedMs: Math.max(0, Date.now() - startedAt),
        transportError: {
          name: String(error?.name || 'Error').slice(0, 80),
          code: /^[A-Z0-9_]{1,40}$/.test(String(error?.code || '')) ? String(error.code) : null
        }
      });
      throw error;
    }
    let bodySnippet = null;
    if (!response.ok && typeof response.clone === 'function') {
      try {
        bodySnippet = String(await response.clone().text())
          .replace(/(authorization|api[_-]?key|token|password)(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
          .slice(0, 512);
      } catch (_) {}
    }
    diagnostics.push({
      ...request,
      status: Number.isFinite(Number(response.status)) ? Number(response.status) : null,
      contentType: response.headers?.get?.('content-type') || null,
      retryAfter: response.headers?.get?.('retry-after') || null,
      requestId: response.headers?.get?.('x-request-id') || response.headers?.get?.('request-id') || null,
      elapsedMs: Math.max(0, Date.now() - startedAt),
      bodyCategory: classifyResponseBody(bodySnippet)
    });
    return response;
  };
}

function summarizeAttempts(sourceSearches = []) {
  return sourceSearches.map(source => ({
    sourceId: source.sourceId,
    requests: source.queriesAttempted,
    failures: source.failedQueryCount,
    status: source.status,
    failureClasses: source.failureClasses || {},
    attempts: (source.attempts || []).map(attempt => ({
      query: attempt.query,
      queryLayer: attempt.queryLayer || null,
      status: attempt.status,
      failureStage: attempt.failureStage || null,
      failureClass: attempt.failureClass || null,
      failureStatus: attempt.failureStatus || null,
      providerReason: attempt.providerReason || null,
      failureReason: attempt.failureReason || null,
      retryAfterMs: Number.isFinite(attempt.retryAfterMs) ? attempt.retryAfterMs : null,
      recordsConsidered: attempt.recordsConsidered || 0,
      licenseRejectedRecords: attempt.licenseRejectedRecords || 0,
      extractedCandidates: attempt.extractedCandidates || 0,
      rejectedByRelevance: attempt.rejectedByRelevance || 0,
      rejectedCandidateSamples: attempt.rejectedCandidateSamples || [],
      extractionDiagnostics: attempt.extractionDiagnostics || null,
      candidatesReturned: attempt.candidatesReturned || 0,
      pagesFetched: attempt.pagesFetched || 0,
      paginationComplete: attempt.paginationComplete ?? null
    }))
  }));
}

function meaningfulCitationTerms(problem, mechanisms = []) {
  const stop = new Set(['about','after','among','from','improve','increase','reduce','prevent','with','into','near','access','program','programs','service','services','community','municipal']);
  return [...new Set([problem, ...mechanisms].join(' ').toLowerCase()
    .split(/[^a-z0-9]+/).filter(term => term.length >= 4 && !stop.has(term)))];
}

function selectRelevantCrossrefSeeds(items = [], problem, mechanisms = [], maxSeeds = 2) {
  const terms = meaningfulCitationTerms(problem, mechanisms);
  if (!terms.length) return [];
  const phraseTerms = mechanisms.map(value => String(value || '').toLowerCase().trim()).filter(value => value.length >= 5);
  const ranked = items.map(item => {
    const title = Array.isArray(item.title) ? item.title.join(' ') : String(item.title || '');
    const abstract = String(item.abstract || '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ');
    const text = (title + ' ' + abstract).toLowerCase();
    const tokens = new Set(text.split(/[^a-z0-9]+/).filter(Boolean));
    const matchedTerms = terms.filter(term => tokens.has(term) ||
      (term.length >= 5 && [...tokens].some(token => token.startsWith(term.slice(0, 6)) || term.startsWith(token.slice(0, 6)))));
    const matchedMechanisms = phraseTerms.filter(term => text.includes(term));
    const doi = String(item.DOI || item.doi || '').trim();
    return { doi, title, year: item.published?.['date-parts']?.[0]?.[0] || null,
      url: item.URL || (doi ? 'https://doi.org/' + doi : null),
      matchedTermCount: matchedTerms.length, matchedTerms, matchedMechanisms,
      providerScore: Number.isFinite(Number(item.score)) ? Number(item.score) : null };
  }).filter(item => item.doi && (item.matchedTermCount >= Math.min(2, terms.length) || item.matchedMechanisms.length > 0));
  ranked.sort((a, b) => b.matchedTermCount - a.matchedTermCount ||
    (b.providerScore || 0) - (a.providerScore || 0) || a.doi.localeCompare(b.doi));
  return ranked.slice(0, Math.max(0, maxSeeds));
}

async function searchCrossrefCitationSeeds({ problem, mechanisms = [], source, fetchImpl, now, maxSeeds = 2 } = {}) {
  if (!source || typeof fetchImpl !== 'function') throw new Error('citation-seed-search-input-required');
  const query = [problem, ...mechanisms.slice(0, 2)].filter(Boolean).join(' ');
  const snapshot = await retrieveEvidenceWithRetry({
    ...source, url: buildEvidenceSearchUrl(source, query)
  }, { fetchImpl, now, retryAttempts: 1, retryBaseDelayMs: 300, requestTimeoutMs: 10000 });
  const payload = parsePayload(snapshot.bytes, snapshot.retrieval?.contentType);
  const items = payload.format === 'json' && Array.isArray(payload.value?.message?.items)
    ? payload.value.message.items : [];
  return { query, requestCount: 1, resultCount: items.length,
    seeds: selectRelevantCrossrefSeeds(items, problem, mechanisms, maxSeeds) };
}

function doiSeedsFromCandidates(candidates = []) {
  const values = [];
  for (const candidate of candidates) {
    values.push(candidate?.doi, candidate?.DOI, candidate?.discovery?.doi,
      candidate?.discovery?.externalId, candidate?.discovery?.url,
      ...(Array.isArray(candidate?.discovery?.provenance) ? candidate.discovery.provenance.map(item => item?.url) : []));
  }
  const dois = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const matches = value.match(/10\.\d{4,9}\/[^\s"'<>]+/gi) || [];
    for (const match of matches) {
      const doi = match.replace(/[.,;:)}]+$/g, '');
      if (doi && !dois.includes(doi)) dois.push(doi);
    }
  }
  return dois;
}

async function runNextWaveDiscoveryTournament({
  problem, geography, jurisdiction = 'CA', workspace = 'municipal',
  mechanisms = [], controlledTerms = [], jurisdictionTerms = {},
  citedWorkIds = [], sources, fetchImpl, maxQueries = 2, now = new Date(),
  enableAutomaticCitationSeedSearch = true,
  discoverImpl = discoverSourceDrivenInterventions
} = {}) {
  if (!Array.isArray(sources) || !sources.length || typeof fetchImpl !== 'function') {
    throw new Error('next-wave-sources-and-fetch-required');
  }
  const plans = buildNextWaveDiscoveryPlans({
    problem, geography, mechanisms, controlledTerms, jurisdictionTerms, citedWorkIds, maxQueries
  });
  const arms = [];
  const transportDiagnostics = [];
  const diagnosticFetch = createDiagnosticFetch(fetchImpl, transportDiagnostics);
  // Matched baseline control: same production adapter, source set and per-source query budget.
  // Without this arm, incremental-yield metrics would be meaningless.
  const baselinePlan = buildDiscoveryQueryPlan(problem, workspace, maxQueries).slice(0, maxQueries);
  const baselineTransportStart = transportDiagnostics.length;
  const baselineDiscovery = await discoverImpl({
    problem, jurisdiction, workspace,
    sources: sources.map(source => ({ ...source, queryLimit: maxQueries })),
    fetchImpl: diagnosticFetch,
    queryPlanOverride: baselinePlan,
    disableAutomaticExpansions: true,
    exhaustQueryPlan: true
  });
  const baselineAttempts = (baselineDiscovery.sourceSearches || []).flatMap(source => source.attempts || []);
  const baselineCandidates = baselineDiscovery.candidates || [];
  arms.push({
    id: 'baseline',
    status: classifyArmOutcome(baselineAttempts, baselineCandidates),
    plannedQueries: baselinePlan.map(item => item.query),
    plannedQueryCount: baselinePlan.length,
    executedQueryCount: baselineAttempts.length,
    failedRequests: baselineAttempts.filter(item => item.status === 'search-failed').length,
    rateLimitedRequests: baselineAttempts.filter(item => item.failureClass === 'rate-limited').length,
    sourceDiagnostics: summarizeAttempts(baselineDiscovery.sourceSearches || []),
    transportDiagnostics: transportDiagnostics.slice(baselineTransportStart),
    candidates: baselineCandidates.map(candidate => ({
      id: candidate.id, name: candidate.name, canonicalName: candidate.canonicalName || candidate.name,
      family: candidate.interventionFamily || [],
      source: candidate.discovery?.source || null,
      discoveryText: candidate.discoveryText || candidate.description || candidate.name,
      recordType: classifyCatalogueRecord(candidate),
      url: candidate.discovery?.externalId || candidate.discovery?.provenance?.[0]?.url || null
    })),
    uniqueCandidates: baselineCandidates.length,
    candidateRecordTypeCounts: summarizeCandidateRecordTypes(baselineCandidates),
    families: [...new Set(baselineCandidates.flatMap(candidate => candidate.interventionFamily || []))].sort()
  });
  for (const plan of plans) {
    // Backward citation expansion uses Crossref's public DOI metadata record.
    // Forward citing-work lists are not generally public through Crossref Cited-by;
    // do not pretend a citation count is a list of citing papers.
    if (plan.id === 'citation-chain') {
      let seeds = [...new Set([...citedWorkIds.map(value => String(value || '').trim()).filter(Boolean), ...doiSeedsFromCandidates(baselineCandidates)])]
        .slice(0, maxQueries);
      let seedSearch = null;
      let seedSearchFailure = null;
      if (!seeds.length && enableAutomaticCitationSeedSearch) {
        try {
          const crossrefSource = SOURCE_REGISTRY.find(source => source.sourceId === 'crossref-works');
          seedSearch = await searchCrossrefCitationSeeds({
            problem, mechanisms, source: crossrefSource, fetchImpl: diagnosticFetch, now, maxSeeds: maxQueries
          });
          seeds = seedSearch.seeds.map(item => item.doi);
        } catch (error) {
          seedSearchFailure = String(error?.message || error).slice(0, 240);
        }
      }
      if (!seeds.length) {
        arms.push({ id: plan.id, status: 'no-seed-works', plannedQueries: [], plannedQueryCount: 0,
          executedQueryCount: seedSearch?.requestCount || 0, seedCount: 0, references: [], referenceCount: 0, candidates: [], uniqueCandidates: 0, families: [],
          seedSearchStatus: seedSearch ? 'completed-no-relevant-seeds' : seedSearchFailure ? 'provider-failed' : 'disabled',
          seedSearchResultCount: seedSearch?.resultCount || 0, seedSearchFailure,
          forwardCitationStatus: 'not-available-through-public-crossref-api', failedRequests: seedSearchFailure ? 1 : 0 });
        continue;
      }
      const references = [];
      const failures = [];
      const citationTransportStart = transportDiagnostics.length;
      const crossrefSource = SOURCE_REGISTRY.find(source => source.sourceId === 'crossref-works');
      for (const doi of seeds) {
        try {
          if (!crossrefSource) throw new Error('crossref-source-registry-entry-missing');
          const snapshot = await retrieveEvidenceWithRetry({
            ...crossrefSource, url: 'https://api.crossref.org/works/' + encodeURIComponent(doi)
          }, { fetchImpl: diagnosticFetch, now, retryAttempts: 1, retryBaseDelayMs: 300, requestTimeoutMs: 10000 });
          const payload = parsePayload(snapshot.bytes, snapshot.retrieval?.contentType);
          const message = payload.format === 'json' ? payload.value?.message : null;
          if (!message || typeof message !== 'object') throw new Error('crossref-work-record-invalid');
          for (const reference of Array.isArray(message.reference) ? message.reference : []) {
            references.push({
              seedDoi: doi,
              doi: reference.DOI || reference.doi || null,
              unstructured: reference.unstructured || null,
              articleTitle: reference['article-title'] || null,
              year: reference.year || null,
              sourceId: 'crossref-works'
            });
          }
        } catch (error) {
          failures.push({ seedDoi: doi, reason: String(error?.message || error) });
        }
      }
      const uniqueReferences = [...new Map(references.map(item =>
        [String(item.doi || item.unstructured || item.articleTitle || '').toLowerCase(), item]
      ).filter(([key]) => key)).values()];
      arms.push({
        id: plan.id,
        status: failures.length === seeds.length ? 'provider-failed'
          : uniqueReferences.length ? 'completed-with-references' : 'executed-empty',
        plannedQueries: seeds.map(doi => 'crossref-work-record:' + doi),
        plannedQueryCount: seeds.length, executedQueryCount: seeds.length,
        seedCount: seeds.length, referenceCount: uniqueReferences.length,
        seedSearchStatus: seedSearch ? 'completed-with-seeds' : 'explicit-or-baseline-doi-seeds',
        seedSearchResultCount: seedSearch?.resultCount || 0,
        seedSearch: seedSearch ? { query: seedSearch.query, requestCount: seedSearch.requestCount,
          seeds: seedSearch.seeds.map(item => ({ doi: item.doi, title: item.title, year: item.year, matchedTerms: item.matchedTerms })) } : null,
        references: uniqueReferences, failedRequests: failures.length, failures,
        transportDiagnostics: transportDiagnostics.slice(citationTransportStart),
        candidates: [], uniqueCandidates: 0, families: [],
        forwardCitationStatus: 'not-available-through-public-crossref-api'
      });
      continue;
    }
    if (!plan.queries.length) {
      arms.push({
        id: plan.id, status: 'no-plan-inputs',
        plannedQueries: [], plannedQueryCount: 0, executedQueryCount: 0,
        candidates: [], uniqueCandidates: 0, families: [], failedRequests: 0
      });
      continue;
    }
    const armSources = sources.map(source => ({ ...source, queryLimit: maxQueries }));
    const armTransportStart = transportDiagnostics.length;
    const discovery = await discoverImpl({
      problem, jurisdiction, workspace, sources: armSources, fetchImpl: diagnosticFetch,
      queryPlanOverride: plan.queries.map(item => ({
        query: item.query, queryLayer: item.queryLayer,
        rationale: item.rationale, requiresSeed: item.requiresSeed
      })),
      disableAutomaticExpansions: true, exhaustQueryPlan: true
    });
    const attempts = (discovery.sourceSearches || []).flatMap(source => source.attempts || []);
    const candidates = discovery.candidates || [];
    const families = [...new Set(candidates.flatMap(candidate => candidate.interventionFamily || []))].sort();
    const failedRequests = attempts.filter(item => item.status === 'search-failed').length;
    arms.push({
      id: plan.id,
      status: classifyArmOutcome(attempts, candidates),
      plannedQueries: plan.queries.map(item => item.query),
      plannedQueryCount: plan.queries.length,
      executedQueryCount: attempts.length,
      failedRequests,
      rateLimitedRequests: attempts.filter(item => item.failureClass === 'rate-limited').length,
      sourceDiagnostics: summarizeAttempts(discovery.sourceSearches || []),
      transportDiagnostics: transportDiagnostics.slice(armTransportStart),
      candidates: candidates.map(candidate => ({
        id: candidate.id, name: candidate.name, canonicalName: candidate.canonicalName || candidate.name,
        family: candidate.interventionFamily || [],
        source: candidate.discovery?.source || null,
        discoveryText: candidate.discoveryText || candidate.description || candidate.name,
        recordType: classifyCatalogueRecord(candidate),
        url: candidate.discovery?.externalId || candidate.discovery?.provenance?.[0]?.url || null
      })),
      uniqueCandidates: candidates.length, candidateRecordTypeCounts: summarizeCandidateRecordTypes(candidates), families
    });
  }
  const baseline = new Set();
  const allNames = new Map();
  for (const arm of arms) {
    for (const candidate of (arm.candidates || [])) {
      const name = stableName(candidate);
      if (!name) continue;
      if (!allNames.has(name)) allNames.set(name, new Set());
      allNames.get(name).add(arm.id);
    }
    if (arm.id === 'baseline') for (const candidate of arm.candidates) baseline.add(stableName(candidate));
  }
  const combinedUniqueCandidates = allNames.size;
  const duplicateAppearances = arms.reduce((n, arm) => n + (arm.candidates || []).length, 0) - combinedUniqueCandidates;
  return {
    schemaVersion: 'vidik.next-wave-discovery-tournament.v1',
    problem, geography, jurisdiction, maxQueries,
    plans: plans.map(plan => ({ id: plan.id, plannedQueryCount: plan.queries.length })),
    arms,
    combinedUniqueCandidates,
    duplicateAppearances,
    combinedIncrementalUniqueCandidates: [...allNames.keys()].filter(name => !baseline.has(name)).length,
    rankingBasis: 'descriptive acquisition yield only; catalogue leads are not verified causal evidence'
  };
}

module.exports = { runNextWaveDiscoveryTournament, createDiagnosticFetch, classifyResponseBody, doiSeedsFromCandidates, classifyArmOutcome, meaningfulCitationTerms, selectRelevantCrossrefSeeds, searchCrossrefCitationSeeds };
