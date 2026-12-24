'use strict';
// Literature recall regression is intentionally kept in the fast discovery suite.
// Crossref fallback budget is tested here so provider fan-out changes stay fast-gated.

const assert = require('node:assert/strict');
const test = require('node:test');
const { taxonomyTerms, expandDiscoveryVocabulary, buildDiscoveryQueryPlan, buildCkanSearchUrl, buildGovUkSearchUrl, extractCkanInterventionLeads, extractGovUkInterventionLeads, extractDeWRApprenticeshipLeads, buildOpenAlexInterventionSearchUrl, buildOpenAireInterventionSearchUrl, extractOpenAlexInterventionLeads, extractCrossrefInterventionLeads, interventionMatchesProblem, expectedInterventionFamilies, inferWorkspaceDomains, inferInterventionFamily, discoveryRecallTerms, discoverSourceDrivenInterventions: discoverSourceDrivenInterventionsRaw, isActionableInterventionTitle, isLiteratureSourceAvailable, sourceRequestOptions, SOURCE_REQUEST_TIMEOUT_MS } = require('../js/source-driven-intervention-discovery');
const discoverSourceDrivenInterventions = options => discoverSourceDrivenInterventionsRaw({
  providerRequestSlot: async () => () => {},
  ...options
});
const { executeDecisionDiscovery } = require('../js/decision-discovery-execution');

const GOVUK_SOURCE = {
  sourceId: 'uk-gov-program-discovery', provider: 'GOV.UK Search API', jurisdiction: 'UK',
  domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'govuk-search-api',
  url: 'https://www.gov.uk/api/search.json'
};

const SOURCE = {
  sourceId: 'ca-program-discovery', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
  domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
  url: 'https://open.canada.ca/data/en/api/3/action/package_search?q='
};

function mockResponse(value) {
  const bytes = Buffer.from(JSON.stringify(value));
  return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => bytes };
}

test('Crossref primary fallback is skipped only when earlier discovery meets candidate and family coverage thresholds', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  assert.equal(mod.shouldRunCrossrefInterventionFallback(
    mod.DISCOVERY_MIN_UNIQUE_CANDIDATES,
    { expectedFamilies: [], coverageRatio: 1 }
  ), false, 'sufficient earlier-source candidates with no required family gaps must avoid duplicate provider work');
  assert.equal(mod.shouldRunCrossrefInterventionFallback(
    mod.DISCOVERY_MIN_UNIQUE_CANDIDATES,
    { expectedFamilies: ['prevention', 'treatment'], coverageRatio: mod.DISCOVERY_TARGET_FAMILY_COVERAGE }
  ), false, 'meeting both candidate and family thresholds must skip Crossref');
  assert.equal(mod.shouldRunCrossrefInterventionFallback(
    mod.DISCOVERY_MIN_UNIQUE_CANDIDATES - 1,
    { expectedFamilies: [], coverageRatio: 1 }
  ), true, 'Crossref remains available when earlier-source candidate recall is insufficient');
  assert.equal(mod.shouldRunCrossrefInterventionFallback(
    mod.DISCOVERY_MIN_UNIQUE_CANDIDATES,
    { expectedFamilies: ['prevention', 'treatment'], coverageRatio: mod.DISCOVERY_TARGET_FAMILY_COVERAGE - 0.01 }
  ), true, 'Crossref remains available when required intervention-family coverage is weak');
});

test('Crossref is queried before OpenAlex and OpenAlex remains the backup provider', async () => {
  const calls = [];
  const gdelt = {
    sourceId: 'gdelt-doc-search', provider: 'GDELT DOC 2.0', jurisdiction: 'international',
    domain: 'intervention-universe', tier: 'secondary_discovery',
    accessMethod: 'public-news-search-api', url: 'https://api.gdeltproject.org/api/v2/doc/doc'
  };
  const result = await discoverSourceDrivenInterventions({
    problem: 'increase employee training completion',
    jurisdiction: 'US',
    workspace: 'business',
    sources: [gdelt],
    rows: 5,
    fetchImpl: async url => {
      const parsed = new URL(url);
      calls.push(parsed.hostname);
      if (parsed.hostname === 'api.gdeltproject.org') return mockResponse({ articles: [] });
      if (parsed.hostname === 'api.openaire.eu') return mockResponse({ results: [] });
      if (parsed.hostname === 'api.crossref.org') return mockResponse({ message: { items: [] } });
      if (parsed.hostname === 'api.openalex.org') return mockResponse({ results: [] });
      throw new Error('unexpected-provider-host:' + parsed.hostname);
    }
  });
  const order = result.sourceSearches.map(source => source.sourceId)
    .filter(sourceId => ['openaire-graph', 'crossref-works', 'openalex-works'].includes(sourceId));
  assert.deepEqual(order, ['openaire-graph', 'crossref-works', 'openalex-works']);
  assert.ok(calls.indexOf('api.crossref.org') < calls.indexOf('api.openalex.org'),
    'Crossref must be queried before OpenAlex when the earlier source has not met coverage thresholds');
});

test('Crossref fallback preserves the validated 18-query recall budget and prioritizes missing families', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const problem = 'reduce emergency department overcrowding';
  const baselineQueries = mod.buildLiteratureFallbackQueries(problem, 'municipal');
  const queries = mod.buildCrossrefInterventionFallbackQueries(
    problem,
    'municipal',
    { missingFamilies: ['health-service'] }
  );
  assert.equal(queries.length, baselineQueries.length,
    'prioritizing missing families must not expand or shrink the validated query set');
  assert.deepEqual(new Set(queries), new Set(baselineQueries),
    'Crossref must retain every baseline recall, class, taxonomy, and mechanism query');
  assert.equal(queries[0], problem);
  const availableHealthQueries = baselineQueries.filter(query => /care navigation|community paramedicine|mobile crisis response|community health worker|mobile clinic|overdose prevention|naloxone distribution|primary care access/i.test(query));
  if (availableHealthQueries.length) {
    assert.ok(queries.indexOf(availableHealthQueries[0]) < 5,
      'health-service family terms already present in the baseline query set must be prioritized without evicting baseline queries');
  }
});

test('OpenAlex intervention fallback retrieves a useful page of literature without adding provider calls', () => {
  const source = { sourceId: 'openalex-works', url: 'https://api.openalex.org/works' };
  const url = new URL(buildOpenAlexInterventionSearchUrl(source, 'emergency department overcrowding', { rows: 5 }));
  assert.equal(url.searchParams.get('per-page'), '20');
  assert.equal(url.searchParams.get('search'), 'emergency department overcrowding');
});

test('OpenAIRE and Europe PMC adapters build bounded requests and preserve lead-only provenance', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY, validateRegistry } = require('../js/source-registry');
  const openaire = SOURCE_REGISTRY.find(source => source.sourceId === 'openaire-graph');
  const europePmc = SOURCE_REGISTRY.find(source => source.sourceId === 'europe-pmc');
  assert.ok(openaire, 'OpenAIRE must be registered as an international causal-research discovery source');
  assert.ok(europePmc, 'Europe PMC must be registered as an international health-research discovery source');
  assert.equal(validateRegistry().filter(result => !result.valid).length, 0, 'new providers must satisfy the governed source descriptor contract');

  const openaireUrl = new URL(mod.buildOpenAireInterventionSearchUrl(openaire, 'hospital waiting times', { rows: 500 }));
  assert.equal(openaireUrl.origin + openaireUrl.pathname, 'https://api.openaire.eu/graph/v3/research-products');
  assert.equal(openaireUrl.searchParams.get('search'), 'hospital waiting times');
  assert.equal(openaireUrl.searchParams.get('type'), 'publication');
  assert.equal(openaireUrl.searchParams.get('page'), '1');
  assert.equal(openaireUrl.searchParams.get('pageSize'), '50', 'provider page size must remain bounded');

  const europeUrl = new URL(mod.buildEuropePmcInterventionSearchUrl(europePmc, 'patient flow management', { rows: 500 }));
  assert.equal(europeUrl.origin + europeUrl.pathname, 'https://www.ebi.ac.uk/europepmc/webservices/rest/search');
  assert.equal(europeUrl.searchParams.get('query'), 'patient flow management');
  assert.equal(europeUrl.searchParams.get('format'), 'json');
  assert.equal(europeUrl.searchParams.get('pageSize'), '50', 'provider page size must remain bounded');

  const openaireLeads = mod.extractOpenAireInterventionLeads({ results: [{
    id: 'openaire-test-1', mainTitle: 'Hospital patient flow management intervention',
    description: 'A controlled evaluation of patient flow management reduced hospital waiting times.'
  }] }, openaire, 'reduce hospital waiting times', 'research', 'hospital waiting times patient flow management');
  const europeLeads = mod.extractEuropePmcInterventionLeads({ resultList: { result: [{
    id: 'PMC123', doi: '10.0000/test', title: 'Hospital patient flow management intervention',
    abstractText: 'A controlled evaluation of patient flow management reduced hospital waiting times.'
  }] } }, europePmc, 'reduce hospital waiting times', 'research', 'hospital waiting times patient flow management');
  for (const lead of [...openaireLeads, ...europeLeads]) {
    assert.equal(lead.evidenceStatus, 'potential');
    assert.equal(lead.discovery.leadOnly, true);
    assert.equal(lead.discovery.effectsImported, false);
    assert.equal(lead.discovery.discoveryOnly, true);
  }
});

test('hiring success accepts a concrete structured-screening intervention and classifies it as employment', () => {
  const candidate = {
    name: 'Reduce unconscious bias in CV screening',
    discoveryText: 'Using structured, skill-based screening can minimise bias and boost diversity in hiring.'
  };
  assert.equal(interventionMatchesProblem('improve hiring success', candidate, 'business'), true);
  const { inferInterventionFamily } = require('../js/source-driven-intervention-discovery');
  assert.ok(inferInterventionFamily(candidate.name).includes('employment'));
});

test('family classification covers the validated school, logistics, and procurement intervention vocabulary', () => {
  const { inferInterventionFamily } = require('../js/source-driven-intervention-discovery');
  const cases = [
    ['attendance mentoring', 'education'],
    ['school attendance intervention', 'education'],
    ['student attendance support', 'education'],
    ['school transportation support', 'education'],
    ['childcare subsidy', 'education'],
    ['child care assistance', 'education'],
    ['route optimization', 'infrastructure'],
    ['delivery scheduling', 'infrastructure'],
    ['fleet optimization', 'infrastructure'],
    ['dispatch optimization', 'infrastructure'],
    ['delivery tracking', 'infrastructure'],
    ['warehouse process automation', 'infrastructure'],
    ['delivery capacity planning', 'infrastructure'],
    ['supplier diversification', 'economic-support'],
    ['carrier diversification', 'economic-support'],
    ['procurement process redesign', 'regulatory'],
    ['procurement workflow automation', 'regulatory'],
    ['e-procurement', 'regulatory'],
    ['digital procurement', 'regulatory'],
    ['purchase order automation', 'regulatory']
  ];

  for (const [name, expectedFamily] of cases) {
    assert.ok(
      inferInterventionFamily(name).includes(expectedFamily),
      name + ' should be classified as ' + expectedFamily
    );
  }
});

test('domain inference does not mistake generic delays for mobility or childcare for health services', () => {
  const construction = inferWorkspaceDomains('reduce construction permitting delays', 'municipal');
  assert.ok(construction.includes('governance'));
  assert.ok(!construction.includes('mobility'), 'generic permitting delays are not a mobility problem');
  assert.ok(!expectedInterventionFamilies('reduce construction permitting delays', 'municipal').includes('mobility-safety'));

  const childcare = inferWorkspaceDomains('improve access to affordable childcare', 'municipal');
  assert.ok(childcare.includes('education'));
  assert.ok(!childcare.includes('health'), 'childcare is not automatically a health-service problem');
  assert.ok(!expectedInterventionFamilies('improve access to affordable childcare', 'municipal').includes('health-service'));
});

test('community accessibility problems retrieve concrete recreation and transport interventions', () => {
  const recreationProblem = 'improve disability-inclusive recreation access';
  const transportProblem = 'improve transport access for people with disability';
  const recreationDomains = inferWorkspaceDomains(recreationProblem, 'community');
  const transportDomains = inferWorkspaceDomains(transportProblem, 'community');
  assert.ok(recreationDomains.includes('accessibility'), 'inclusive recreation must activate the community accessibility domain');
  assert.ok(transportDomains.includes('accessibility'), 'disability-related transport access must activate the community accessibility domain');

  const recreationTerms = taxonomyTerms(recreationProblem, 'community');
  const transportTerms = taxonomyTerms(transportProblem, 'community');
  assert.ok(recreationTerms.includes('accessible recreation programming'));
  assert.ok(recreationTerms.includes('adaptive recreation'));
  assert.ok(transportTerms.includes('accessible transit'));
  assert.ok(transportTerms.includes('paratransit'));
  assert.ok(transportTerms.includes('travel training'));
});

test('municipal education taxonomy supplies class terms for attendance and childcare discovery', () => {
  const attendance = taxonomyTerms('reduce school absenteeism', 'municipal');
  const childcare = taxonomyTerms('improve access to affordable childcare', 'municipal');
  assert.ok(attendance.includes('school attendance'));
  assert.ok(attendance.includes('attendance mentoring'));
  assert.ok(childcare.includes('childcare subsidy'));
  assert.ok(childcare.includes('child care assistance'));

  const food = taxonomyTerms('evaluate interventions for food insecurity', 'municipal');
  assert.ok(food.includes('food voucher'));
  assert.ok(food.includes('community food hub'));

  const researchFood = taxonomyTerms('evaluate interventions for food insecurity', 'research');
  assert.ok(researchFood.includes('food voucher'));
  assert.ok(researchFood.includes('community food hub'));
  assert.ok(expectedInterventionFamilies('evaluate interventions for food insecurity', 'research').includes('food-access'));

  const ruralMobility = taxonomyTerms('study interventions to improve rural mobility', 'research');
  assert.ok(ruralMobility.includes('demand responsive transit'));
  assert.ok(ruralMobility.includes('community transportation'));
  assert.ok(expectedInterventionFamilies('study interventions to improve rural mobility', 'research').includes('mobility-safety'));
});

test('youth violence relevance excludes generic school attendance records', () => {
  assert.equal(
    interventionMatchesProblem('reduce youth violence', {
      name: 'school attendance',
      discoveryText: 'A study of mentoring relationship outcomes and student attendance.'
    }, 'community'),
    false,
    'generic attendance language must not qualify as a youth-violence intervention'
  );
  for (const name of ['youth mentoring', 'credible messenger', 'safe passage', 'community violence intervention']) {
    assert.equal(
      interventionMatchesProblem('reduce youth violence', { name, discoveryText: name }, 'community'),
      true,
      name + ' should remain eligible for youth-violence discovery'
    );
  }
});

test('flood relevance excludes heat and smoke interventions while retaining concrete flood mechanisms', () => {
  const problem = 'reduce flood damage';
  const decoys = [
    'clean air shelter',
    'cooling centre',
    'shade infrastructure',
    'wildfire smoke mitigation',
    'home weatherization',
    'emergency shelter'
  ];
  for (const name of decoys) {
    assert.equal(
      interventionMatchesProblem(problem, { name, discoveryText: name + ' is a climate resilience intervention.' }, 'municipal'),
      false,
      'flood decisions must not admit the unrelated climate intervention: ' + name
    );
  }

  const valid = [
    'Flood mitigation program: property acquisition and buyout',
    'Flood mitigation program: building elevation',
    'Flood mitigation program: floodproofing of existing structures',
    'Stormwater retention',
    'Drainage improvement',
    'Flood early warning system',
    'Floodplain management'
  ];
  for (const name of valid) {
    assert.equal(
      interventionMatchesProblem(problem, { name, discoveryText: name }, 'municipal'),
      true,
      'concrete flood mechanism should remain eligible as a lead: ' + name
    );
  }
});

test('customer accessibility relevance does not promote a broad accessibility action plan as a customer intervention', () => {
  const candidate = {
    name: 'Veterans Affairs Canada Accessibility Action Plan 2022-2025',
    discoveryText: 'A department-wide plan covering employment, the built environment, information and communication technologies, and accessibility feedback.'
  };
  assert.equal(
    interventionMatchesProblem('improve accessibility for customers with disabilities', candidate, 'business'),
    false
  );
});

test('slow jurisdiction catalogues receive bounded provider-specific request timeouts', () => {
  assert.deepEqual(SOURCE_REQUEST_TIMEOUT_MS, {
    'us-open-data-program-discovery': 15000,
    'au-open-data-program-discovery': 20000
  });
  assert.equal(sourceRequestOptions({ sourceId: 'us-open-data-program-discovery' }).requestTimeoutMs, 15000);
  assert.equal(sourceRequestOptions({ sourceId: 'au-open-data-program-discovery' }).requestTimeoutMs, 20000);
  assert.equal(sourceRequestOptions({ sourceId: 'ca-ontario-program-discovery' }).requestTimeoutMs, 8000);
  assert.equal(sourceRequestOptions({ sourceId: 'uk-open-data-program-discovery' }).requestTimeoutMs, 8000);
});

test('source failure classification distinguishes terminal API failures from retryable transport failures', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('openaire-auth-token-http:410')), { class: 'endpoint-gone', stage: 'authentication', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('openaire-auth-token-http:401')), { class: 'authentication', stage: 'authentication', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('openaire-auth-token-http:503')), { class: 'upstream-5xx', stage: 'authentication', terminal: false });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('openaire-auth-token-http:429')), { class: 'rate-limited', stage: 'authentication', terminal: false });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('upstream-http:404')), { class: 'upstream-4xx', stage: 'retrieval', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('upstream-http:503')), { class: 'upstream-5xx', stage: 'retrieval', terminal: false });
  const cooldown = new Error('upstream-http:429'); cooldown.status = 429; cooldown.retryAfterMs = 60000;
  assert.deepEqual(mod.classifyDiscoveryFailure(cooldown), { class: 'rate-limited', stage: 'retrieval', terminal: true });
  const activeCooldown = new Error('provider-cooldown-active'); activeCooldown.status = 429; activeCooldown.retryAfterMs = 60000;
  assert.deepEqual(mod.classifyDiscoveryFailure(activeCooldown), { class: 'rate-limited', stage: 'provider-cooldown', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('fetch failed: ECONNRESET')), { class: 'transport-retryable', stage: 'retrieval', terminal: false });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('source-driven-response-not-json')), { class: 'response-parse', stage: 'retrieval', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('upstream-content-too-large')), { class: 'response-size-limit', stage: 'retrieval', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('fetch-unavailable')), { class: 'acquisition-config', stage: 'configuration', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('datagov-api-key-required')), { class: 'acquisition-config', stage: 'configuration', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('redirect-must-use-https')), { class: 'redirect-policy', stage: 'redirect-validation', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('upstream-redirect-missing-location')), { class: 'redirect-policy', stage: 'redirect-validation', terminal: true });
  assert.deepEqual(mod.classifyDiscoveryFailure(new Error('source-provider-jurisdiction-domain-required')), { class: 'source-contract', stage: 'source-validation', terminal: true });
});

test('terminal source failures trip a circuit breaker instead of repeating the same query budget', async () => {
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce violent crime',
    jurisdiction: 'CA',
    sources: [SOURCE],
    fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => Buffer.alloc(0) })
  });
  const search = result.sourceSearches.find(item => item.sourceId === SOURCE.sourceId);
  assert.ok(search);
  assert.equal(search.terminalFailure, true);
  assert.equal(search.queriesAttempted, 1);
  assert.ok(search.skippedQueries > 0);
  assert.equal(search.failureClasses['upstream-4xx'], 1);
  assert.equal(search.failureStages.retrieval, 1);
  assert.equal(search.attempts[0].failureClass, 'upstream-4xx');
  assert.equal(search.attempts[0].terminal, true);
  assert.equal(search.status, 'search-failed');
});

test('source-aware routing skips expansion for a source with sustained non-productive failures', async () => {
  let calls = 0;
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce violent crime',
    jurisdiction: 'CA',
    sources: [SOURCE],
    fetchImpl: async () => {
      calls += 1;
      if (calls % 2 === 0) {
        return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => Buffer.from(JSON.stringify({ result: { results: [] } })) };
      }
      return { ok: false, status: 503, headers: { get: () => null }, arrayBuffer: async () => Buffer.alloc(0) };
    }
  });
  const search = result.sourceSearches.find(item => item.sourceId === SOURCE.sourceId);
  assert.ok(search);
  assert.equal(search.routeExpansion, false);
  assert.equal(search.candidatesReturned, 0);
  assert.equal(search.failedQueryCount, 9);
  assert.equal(search.queriesAttempted, 18);
  assert.ok(search.failureRatio >= 0.5);
  assert.equal(search.skippedQueries, 0);
  assert.ok(search.attempts.every(attempt => attempt.queryPhase !== 'expansion'));
  assert.equal(calls, 18);
});

test('repeated retryable source failures are bounded without hiding the failure', async () => {
  const mod = require('../js/source-driven-intervention-discovery');
  let calls = 0;
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce violent crime',
    jurisdiction: 'CA',
    sources: [SOURCE],
    fetchImpl: async () => {
      calls += 1;
      return { ok: false, status: 503, headers: { get: () => null }, arrayBuffer: async () => Buffer.alloc(0) };
    }
  });
  const search = result.sourceSearches.find(item => item.sourceId === SOURCE.sourceId);
  assert.ok(search);
  assert.equal(search.terminalFailure, true);
  assert.equal(search.queriesAttempted, mod.MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES);
  assert.equal(calls, mod.MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES);
  assert.equal(search.failureClasses['upstream-5xx'], mod.MAX_CONSECUTIVE_RETRYABLE_SOURCE_FAILURES);
  assert.equal(search.status, 'search-failed');
});

test('literature fallback records classified retrieval failures', async () => {
  const previousOpenAireToken = process.env.OPENAIRE_API_TOKEN;
  const previousOpenAireClientId = process.env.OPENAIRE_CLIENT_ID;
  const previousOpenAireClientSecret = process.env.OPENAIRE_CLIENT_SECRET;
  delete process.env.OPENAIRE_CLIENT_ID;
  delete process.env.OPENAIRE_CLIENT_SECRET;
  process.env.OPENAIRE_API_TOKEN = 'test-openaire-service-token';
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce wildfire smoke exposure',
    jurisdiction: 'CA',
    fetchImpl: async url => {
      const host = new URL(url).hostname;
      if (['api.openalex.org', 'api.crossref.org', 'api.openaire.eu', 'www.ebi.ac.uk'].includes(host)) {
        return { ok: false, status: 503, headers: { get: () => null }, arrayBuffer: async () => Buffer.alloc(0) };
      }
      return mockResponse({ result: { results: [] } });
    }
  });
  if (previousOpenAireToken === undefined) delete process.env.OPENAIRE_API_TOKEN;
  else process.env.OPENAIRE_API_TOKEN = previousOpenAireToken;
  if (previousOpenAireClientId === undefined) delete process.env.OPENAIRE_CLIENT_ID;
  else process.env.OPENAIRE_CLIENT_ID = previousOpenAireClientId;
  if (previousOpenAireClientSecret === undefined) delete process.env.OPENAIRE_CLIENT_SECRET;
  else process.env.OPENAIRE_CLIENT_SECRET = previousOpenAireClientSecret;
  const literature = result.sourceSearches.filter(search => ['openalex-works', 'crossref-works', 'openaire-graph'].includes(search.sourceId));
  assert.ok(literature.length > 0);
  const failedAttempts = literature.flatMap(search => search.attempts || []).filter(attempt => attempt.status === 'search-failed');
  assert.ok(failedAttempts.length > 0);
  assert.ok(failedAttempts.every(attempt => attempt.failureClass === 'upstream-5xx'));
  assert.ok(failedAttempts.every(attempt => attempt.failureStatus === 503));
  assert.ok(failedAttempts.every(attempt => attempt.failureStage === 'retrieval'));
  assert.ok(failedAttempts.every(attempt => attempt.terminal === false));
});



test('literature fallback forwards the case abort signal into provider retrieval', async () => {
  const controller = new AbortController();
  let literatureSignalAborted = false;
  const discovery = discoverSourceDrivenInterventions({
    problem: 'reduce wildfire smoke exposure',
    jurisdiction: 'CA',
    signal: controller.signal,
    fetchImpl: async (url, options = {}) => {
      const host = new URL(url).hostname;
      if (host === 'api.openalex.org') {
        const requestSignal = options.signal;
        controller.abort(new Error('case-aborted'));
        if (requestSignal.aborted) {
          literatureSignalAborted = true;
          throw requestSignal.reason;
        }
        await new Promise((resolve, reject) => {
          requestSignal.addEventListener('abort', () => reject(requestSignal.reason), { once: true });
          setTimeout(() => reject(new Error('literature-request-did-not-abort')), 100);
        });
      }
      return mockResponse({ result: { results: [] } });
    }
  });
  await assert.rejects(discovery, /case-aborted/);
  assert.equal(literatureSignalAborted, true, 'case cancellation must reach the in-flight literature provider request');
});

test('literature fallback stops after three consecutive retryable failures per provider and records skipped queries', async () => {
  const previousOpenAireToken = process.env.OPENAIRE_API_TOKEN;
  const previousOpenAireClientId = process.env.OPENAIRE_CLIENT_ID;
  const previousOpenAireClientSecret = process.env.OPENAIRE_CLIENT_SECRET;
  delete process.env.OPENAIRE_CLIENT_ID;
  delete process.env.OPENAIRE_CLIENT_SECRET;
  process.env.OPENAIRE_API_TOKEN = 'test-openaire-service-token';
  const callsByHost = {};
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce wildfire smoke exposure',
    jurisdiction: 'CA',
    fetchImpl: async url => {
      const host = new URL(url).hostname;
      callsByHost[host] = (callsByHost[host] || 0) + 1;
      if (host === 'api.openalex.org' || host === 'api.crossref.org' || host === 'api.openaire.eu') {
        return { ok: false, status: 503, headers: { get: () => null }, arrayBuffer: async () => Buffer.alloc(0) };
      }
      return mockResponse({ result: { results: [] } });
    }
  });
  if (previousOpenAireToken === undefined) delete process.env.OPENAIRE_API_TOKEN;
  else process.env.OPENAIRE_API_TOKEN = previousOpenAireToken;
  if (previousOpenAireClientId === undefined) delete process.env.OPENAIRE_CLIENT_ID;
  else process.env.OPENAIRE_CLIENT_ID = previousOpenAireClientId;
  if (previousOpenAireClientSecret === undefined) delete process.env.OPENAIRE_CLIENT_SECRET;
  else process.env.OPENAIRE_CLIENT_SECRET = previousOpenAireClientSecret;
  const literature = result.sourceSearches.filter(search => ['openalex-works', 'crossref-works', 'openaire-graph'].includes(search.sourceId));
  assert.equal(literature.length, 3, 'health-irrelevant wildfire smoke search must omit Europe PMC');
  for (const search of literature) {
    assert.equal(search.queriesAttempted, 3);
    assert.equal(search.terminalFailure, true);
    assert.equal(search.stopReason, 'retryable-failure-circuit-breaker');
    assert.equal(search.skippedQueries, search.queryBudget - 3);
    assert.equal(search.failedQueryCount, 3);
    assert.equal(search.failureClasses['upstream-5xx'], 3);
    assert.equal(search.failureStages.retrieval, 3);
    assert.ok(search.attempts.every(attempt => attempt.status === 'search-failed' && attempt.failureClass === 'upstream-5xx'));
  }
  assert.equal(callsByHost['api.openalex.org'], 9, 'each of three failed queries receives two bounded retries');
  assert.equal(callsByHost['api.crossref.org'], 9, 'each of three failed queries receives two bounded retries');
  assert.equal(result.recommendationEligible, false);
});

test('live default discovery retries a transient OpenAlex rate limit and preserves wildfire-smoke recall', async () => {
  let openAlexCalls = 0;
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce wildfire smoke exposure',
    jurisdiction: 'CA',
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.hostname === 'api.openalex.org') {
        openAlexCalls += 1;
        if (openAlexCalls === 1) return {
          ok: false, status: 429,
          headers: { get: name => name.toLowerCase() === 'retry-after' ? '0' : null },
          text: async () => JSON.stringify({ error: { message: 'rate limited for test' } })
        };
        return mockResponse({ results: [{
          id: 'W-wildfire-smoke',
          display_name: 'Clean air shelter programs for wildfire smoke exposure',
          abstract_inverted_index: {
            'This': [0], 'study': [1], 'describes': [2], 'wildfire': [3],
            'smoke': [4], 'mitigation': [5], 'approaches': [6]
          }
        }] });
      }
      return mockResponse({ result: { results: [] } });
    }
  });
  const openAlexSearch = result.sourceSearches.find(search => search.sourceId === 'openalex-works');
  assert.ok(openAlexSearch?.attempts?.[0]?.status === 'candidates-found');
  assert.ok(openAlexCalls >= 2, 'the first OpenAlex 429 must be retried before advancing the query plan');
  assert.ok(result.candidates.some(candidate => /clean air shelter/i.test(candidate.name)));
  assert.ok(result.candidates.every(candidate => candidate.discovery?.leadOnly === true));
  assert.ok(result.candidates.every(candidate => candidate.discovery?.effectsImported === false));
  assert.equal(result.recommendationEligible, false);
});


test('GOV.UK excludes consultations, compliance guidance, strategies and report announcements as intervention titles', () => {
  const leads = extractGovUkInterventionLeads({ results: [
    { title: 'Air quality: reducing nitrogen dioxide air pollution in 33 local authorities', description: 'We are seeking views on how to reduce nitrogen dioxide air pollution.', link: '/consultations/air-quality' },
    { title: 'Preventing air pollution', description: 'What your business must do to prevent air pollution, including permits and local emissions controls.', link: '/guidance/preventing-air-pollution' },
    { title: 'HS2 air quality strategy', description: 'The strategy sets out how emissions associated with construction will be managed.', link: '/government/publications/hs2-air-quality-strategy' },
    { title: 'Joint working improving children’s access to mental health services', description: 'A new joint report shows that more children are getting support.', link: '/government/publications/mental-health-joint-working' }
  ] }, GOVUK_SOURCE, 'improve air quality and mental health access', 'municipal');
  assert.equal(leads.length, 0);
});

test('Crossref does not promote generic topic mentions as executable interventions', () => {
  const source = { sourceId: 'crossref-works', provider: 'Crossref', jurisdiction: 'international', domain: 'intervention-universe', url: 'https://api.crossref.org/works' };
  const leads = extractCrossrefInterventionLeads({ message: { items: [{
    DOI: '10.0000/opioid-topic',
    title: ['Harnessing Predictive Analytics to Reduce Opioid Misuse, Opioid Use Disorder, and Overdose Deaths in the United States'],
    abstract: 'The article discusses naloxone distribution and overdose prevention as public health topics, but does not evaluate a delivery program or intervention.'
  }] } }, source, 'reduce opioid overdose deaths', 'municipal', 'reduce opioid overdose deaths naloxone distribution overdose prevention');
  assert.ok(!leads.some(lead => /^(naloxone distribution|overdose prevention|opioid overdose deaths)$/i.test(lead.name)));
});

test('GOV.UK discovery extracts official intervention-program leads without importing effects', () => {
  const leads = extractGovUkInterventionLeads({ results: [
    { title: 'Digital Inclusion Innovation Fund', description: 'Funding for local digital inclusion interventions and projects.', link: '/government/publications/digital-inclusion-innovation-fund', format: 'guidance' }
  ] }, GOVUK_SOURCE, 'reduce digital access gaps', 'municipal');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].name, 'Digital Inclusion Innovation Fund');
  assert.equal(leads[0].discovery.leadOnly, true);
  assert.equal(leads[0].discovery.effectsImported, false);
  assert.equal(leads[0].discovery.provenance[0].sourceId, GOVUK_SOURCE.sourceId);
});

test('GOV.UK extraction recognizes schemes and funds when the intervention is described by the official page', () => {
  const leads = extractGovUkInterventionLeads({ results: [
    { title: 'Gigabit Broadband Voucher Scheme', description: 'A voucher scheme that funds eligible broadband installation for local premises.', link: '/guidance/gigabit-broadband-voucher-scheme', format: 'guidance' },
    { title: 'Digital Inclusion Action Plan', description: 'A government action plan for improving digital inclusion and access.', link: '/government/publications/digital-inclusion-action-plan', format: 'policy' }
  ] }, GOVUK_SOURCE, 'reduce digital access gaps', 'municipal');
  assert.equal(leads.length, 2);
  assert.deepEqual(leads.map(lead => lead.name), ['Gigabit Broadband Voucher Scheme', 'Digital Inclusion Action Plan']);
});

test('OpenAlex literature fallback retains a query-backed wildfire intervention without requiring a separate research cue', () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'intervention-universe', url: 'https://api.openalex.org/works?search=' };
  const leads = extractOpenAlexInterventionLeads({ results: [{ id: 'W-WILDFIRE', display_name: 'Wildfire smoke exposure outcomes', abstract_inverted_index: {
    'This': [0], 'study': [1], 'describes': [2], 'wildfire': [3], 'smoke': [4], 'mitigation': [5], 'measures': [6]
  } }] }, source, 'reduce wildfire smoke exposure', 'municipal', 'wildfire smoke mitigation');
  assert.ok(leads.some(lead => lead.name === 'wildfire smoke mitigation'));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('OpenAlex does not invent an intervention from query terms absent from the paper', () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'intervention-universe', url: 'https://api.openalex.org/works?search=' };
  const leads = extractOpenAlexInterventionLeads({ results: [{
    id: 'W-ENERGY-COSTS',
    display_name: 'Poverty and obesity: the role of energy density and energy costs',
    abstract_inverted_index: {
      'Poverty': [0], 'and': [1], 'obesity': [2], 'the': [3],
      'role': [4], 'of': [5], 'energy': [6], 'density': [7], 'and-costs': [8]
    }
  }] }, source, 'reduce energy costs', 'business', 'reduce energy costs home energy assistance');
  assert.ok(!leads.some(lead => /home energy assistance/i.test(lead.name)));
});

test('construction-permitting relevance rejects adjacent transit interventions even when source text mentions permits', () => {
  const problem = 'reduce construction permitting delays';
  assert.equal(interventionMatchesProblem(problem, {
    name: 'transit frequency',
    discoveryText: 'A municipal mobility paper discussing construction permitting delays and transit frequency.'
  }, 'municipal'), false, 'mobility-domain overlap and source-text mentions must not make transit frequency relevant to permit delays');
  assert.equal(interventionMatchesProblem(problem, {
    name: 'permit modernization',
    discoveryText: 'A programme to modernize construction permit review and reduce approval delays.'
  }, 'municipal'), true, 'a permit-specific mechanism must remain relevant');
});

test('OpenAlex rejects the live traffic-calming false positive for construction permitting delays', () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'intervention-universe', url: 'https://api.openalex.org/works?search=' };
  const leads = extractOpenAlexInterventionLeads({ results: [{
    id: 'W188470446',
    display_name: 'TRAFFIC CALMING OF STATE HIGHWAYS: APPLICATION NEW ENGLAND',
    abstract_inverted_index: {
      'This': [0], 'study': [1], 'evaluates': [2], 'traffic': [3], 'calming': [4],
      'of': [5], 'arterials': [6], 'and': [7], 'the': [8], 'construction': [9],
      'of': [10], 'roundabouts': [11], 'to': [12], 'reduce': [13], 'pedestrian': [14],
      'injuries': [15]
    }
  }] }, source, 'reduce construction permitting delays', 'municipal', 'reduce construction permitting delays traffic calming');
  assert.ok(!leads.some(lead => /traffic calming/i.test(lead.name)));
});

test('query-backed enterprise intervention terms survive conservative literature domain classification', () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'causal-evidence', url: 'https://api.openalex.org/works?search=' };
  const leads = extractOpenAlexInterventionLeads({
    results: [{
      id: 'W-PROCUREMENT',
      display_name: 'Operational purchasing outcomes',
      abstract_inverted_index: {
        'We': [0], 'examined': [1], 'e-procurement': [2],
        'implementation': [3], 'across': [4], 'organizations': [5]
      }
    }]
  }, source, 'reduce procurement cycle time', 'enterprise', 'reduce procurement cycle time e-procurement');
  assert.ok(leads.some(lead => lead.name === 'e-procurement'));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('query-backed literature terms still obey enterprise problem relevance', () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'causal-evidence', url: 'https://api.openalex.org/works?search=' };
  const leads = extractOpenAlexInterventionLeads({
    results: [{ id: 'W-UNRELATED', display_name: 'E-procurement in clinical trials' }]
  }, source, 'reduce employee burnout', 'enterprise', 'reduce employee burnout e-procurement');
  assert.equal(leads.length, 0);
});

test('OpenAlex abstract-backed literature retains intervention leads when the title omits the intervention term', () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'intervention-universe', url: 'https://api.openalex.org/works?search=' };
  const leads = extractOpenAlexInterventionLeads({ results: [{ id: 'W1', display_name: 'Youth employment outcomes', abstract_inverted_index: {
    'We': [0], 'evaluated': [1], 'a': [2], 'job': [3], 'placement': [4], 'programme': [5], 'for': [6], 'young': [7], 'people': [8]
  } }] }, source, 'reduce youth unemployment', 'municipal', 'reduce youth unemployment job placement');
  assert.ok(leads.some(lead => /job placement/i.test(lead.name)));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('pedestrian-injury discovery prioritizes executable road-safety interventions', async () => {
  const { buildDiscoveryQueryPlan, discoveryRecallTerms } = require('../js/source-driven-intervention-discovery');
  const terms = discoveryRecallTerms('reduce pedestrian injuries', 'municipal');
  assert.ok(terms.includes('traffic calming'));
  assert.ok(terms.includes('pedestrian crossing'));
  assert.ok(terms.includes('safe routes to school'));
  const plan = buildDiscoveryQueryPlan('reduce pedestrian injuries', 'municipal');
  assert.ok(plan.some(item => item.query === 'traffic calming'));
  assert.ok(plan.some(item => item.query === 'pedestrian crossing'));
  assert.ok(plan.some(item => item.query === 'safe routes to school'));

  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce pedestrian injuries',
    jurisdiction: 'CA',
    sources: [SOURCE],
    fetchImpl: async () => mockResponse({ result: { results: [
      { id: 'traffic-calming', title: 'Traffic calming program', notes: 'Road design changes reduce vehicle speed near pedestrian crossings.' },
      { id: 'safe-routes', title: 'Safe Routes to School program', notes: 'School-area crossing upgrades and walking safety improvements.' },
      { id: 'raw-stats', title: 'Pedestrian injury statistics', notes: 'Annual counts of pedestrian injuries.' }
    ] } })
  });
  assert.ok(result.candidates.some(candidate => /traffic calming program/i.test(candidate.name)));
  assert.ok(result.candidates.some(candidate => /safe routes to school program/i.test(candidate.name)));
  assert.ok(!result.candidates.some(candidate => /injury statistics/i.test(candidate.name)));
  assert.ok(result.candidates.every(candidate => candidate.discovery.leadOnly === true && candidate.discovery.effectsImported === false));
  assert.equal(result.recommendationEligible, false);
});

test('bounded thesaurus expansion broadens problem vocabulary before intervention-family search', () => {
  const variants = expandDiscoveryVocabulary('reduce violent crime', 'municipal', 8);
  assert.equal(variants[0], 'reduce violent crime');
  assert.ok(variants.includes('reduce serious violence'));
  assert.ok(variants.includes('reduce community violence'));
  assert.ok(variants.length <= 8);
  assert.ok(!variants.some(value => /dataset|statistics|report/i.test(value)));
});

test('workspace thesaurus uses pertinent terminology for non-municipal discovery', () => {
  const business = expandDiscoveryVocabulary('reduce customer churn', 'business', 8);
  const enterprise = expandDiscoveryVocabulary('reduce digital access gaps', 'enterprise', 8);
  assert.ok(business.includes('reduce customer attrition'));
  assert.ok(enterprise.includes('reduce digital divide'));
});

test('business workforce discovery does not misclassify apprentice as housing', () => {
  const { inferWorkspaceDomains, expectedInterventionFamilies, buildDiscoveryQueryPlan } = require('../js/source-driven-intervention-discovery');
  const apprenticeshipProblem = 'improve apprentice completion in construction trades';
  const apprenticeshipDomains = inferWorkspaceDomains(apprenticeshipProblem, 'business');
  assert.ok(apprenticeshipDomains.includes('employment'));
  assert.ok(!apprenticeshipDomains.includes('housing'), 'the substring “rent” inside “apprentice” must not create a housing domain');
  const apprenticeshipTaxonomy = taxonomyTerms(apprenticeshipProblem, 'business');
  assert.ok(apprenticeshipTaxonomy.includes('apprenticeship completion support'));
  assert.ok(apprenticeshipTaxonomy.includes('employer-led apprenticeship mentoring'));
  const apprenticeshipPlan = buildDiscoveryQueryPlan(apprenticeshipProblem, 'business');
  assert.ok(apprenticeshipPlan.some(item => /apprenticeship completion support/.test(item.query)));
  assert.ok(apprenticeshipPlan.some(item => /employer-led apprenticeship mentoring/.test(item.query)));
  const apprenticeshipFamilies = expectedInterventionFamilies(apprenticeshipProblem, 'business');
  assert.ok(apprenticeshipFamilies.includes('employment'));
  assert.ok(!apprenticeshipFamilies.includes('housing'));
  const apprenticeshipQueries = buildDiscoveryQueryPlan(apprenticeshipProblem, 'business').map(item => item.query.toLowerCase());
  assert.ok(apprenticeshipQueries.some(query => /job placement|career pathway|manager training|skills training/.test(query)));
  assert.ok(!apprenticeshipQueries.some(query => /housing first|rapid rehousing|supportive housing/.test(query)));

  const healthcareStaffProblem = 'improve retention of rural healthcare staff';
  const healthcareStaffDomains = inferWorkspaceDomains(healthcareStaffProblem, 'business');
  assert.ok(healthcareStaffDomains.includes('employment'), 'staff retention must enter the business employment domain');
  assert.ok(healthcareStaffDomains.includes('health'), 'the healthcare context must remain represented');
  assert.ok(inferWorkspaceDomains('improve reliability of school buses', 'municipal').includes('mobility'),
    'plural bus terms must continue to match the mobility domain');
  assert.ok(inferWorkspaceDomains('reduce assaults near schools', 'municipal').includes('public-safety'),
    'plural injury terms must continue to match the safety domain');
});

test('digital-access taxonomy expands into concrete intervention queries', () => {
  const terms = taxonomyTerms('reduce digital access gaps', 'municipal');
  assert.ok(terms.includes('digital inclusion'));
  assert.ok(terms.includes('broadband voucher scheme'));
  assert.ok(terms.includes('digital lifeline fund'));
});

test('GOV.UK extraction can use intervention signals in the official description', () => {
  const leads = extractGovUkInterventionLeads({ results: [
    { title: 'Digital inclusion', description: 'A government programme provides device grants and broadband vouchers to improve access.', link: '/digital-inclusion', format: 'guide' }
  ] }, GOVUK_SOURCE, 'reduce digital access gaps', 'municipal');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].name, 'Digital inclusion');
});

test('GOV.UK query construction remains HTTPS and bounded', () => {
  const url = new URL(buildGovUkSearchUrl(GOVUK_SOURCE, 'digital inclusion', { rows: 10 }));
  assert.equal(url.protocol, 'https:');
  assert.equal(url.searchParams.get('q'), 'digital inclusion');
  assert.equal(url.searchParams.get('count'), '10');
  assert.equal(url.searchParams.get('fields'), 'title,description,link,format');
  assert.throws(() => buildGovUkSearchUrl(GOVUK_SOURCE, 'digital inclusion', { rows: 101 }), /page-size-invalid/);
});

test('weak live discovery expands through the workspace taxonomy without importing effects', async () => {
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce youth unemployment', jurisdiction: 'AU',
    sources: [
      { sourceId: 'sa-open-data-program-discovery', provider: 'South Australian Government Data Directory', jurisdiction: 'SA', domain: 'intervention-universe', url: 'https://data.sa.gov.au/data/api/3/action/package_search?q=' }
    ],
    fetchImpl: async () => mockResponse({ result: { results: [] } })
  });
  assert.equal(result.candidates.length, 0);
  assert.equal(result.recommendationEligible, false);
  assert.ok(result.sourceSearches.some(search => search.sourceId === 'sa-open-data-program-discovery'));
  assert.ok(result.sourceSearches.some(search => search.status === 'search-failed' || search.status === 'searched-empty'));
});

test('CKAN discovery creates potential leads with provenance and no imported effects', async () => {
  const result = await discoverSourceDrivenInterventions({
    problem: 'food insecurity', sources: [SOURCE], fetchImpl: async () => mockResponse({ result: { results: [
      { id: 'food-program-1', title: 'Community food access program', notes: 'Local food support and access.', tags: [{ name: 'food' }, { name: 'poverty' }] }
    ] } })
  });
  assert.equal(result.candidates.length, 1);
  const lead = result.candidates[0];
  assert.equal(lead.evidenceStatus, 'potential');
  assert.equal(lead.discovery.discoveryOnly, true);
  assert.equal(lead.discovery.effectsImported, false);
  assert.equal(lead.discovery.provenance[0].sourceId, SOURCE.sourceId);
  assert.equal(result.recommendationEligible, false);
  assert.equal(result.sourceSearches[0].status, 'candidates-found');
});

test('source-driven discovery is wired into decision execution and remains evidence-gated', async () => {
  const run = await executeDecisionDiscovery({
    problem: 'food insecurity',
    requiredSourceTypes: ['intervention-library'],
    autoDiscoverInterventionSources: true,
    fetchImpl: async () => mockResponse({ result: { results: [
      { id: 'food-program-2', title: 'Municipal food access program', notes: 'Food access intervention.' }
    ] } }),
    statusQuo: { explicit: true, id: 'status-quo-food' }
  });
  assert.equal(run.candidates.length, 1);
  assert.equal(run.candidates[0].discovery.sourceType, 'intervention-library');
  assert.equal(run.candidates[0].discovery.effectsImported, false);
  assert.equal(run.candidates[0].evidenceState, 'evidence-gap');
  assert.equal(run.governance.recommendationAllowed, false);
});

test('source-driven discovery records upstream failure instead of inventing an empty result', async () => {
  const result = await discoverSourceDrivenInterventions({ problem: 'urban flooding', sources: [SOURCE], fetchImpl: async () => mockResponse({ error: true }) });
  assert.equal(result.sourceSearches[0].status, 'search-failed');
  assert.equal(result.candidates.length, 0);
});

test('mobility problems retain infrastructure interventions during semantic relevance filtering', async () => {
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce traffic fatalities', jurisdiction: 'CA', sources: [SOURCE],
    fetchImpl: async () => mockResponse({ result: { results: [
      { id: 'traffic-enforcement', title: 'Traffic safety enforcement program', notes: 'Municipal enforcement intervention for road safety.' },
      { id: 'road-infrastructure', title: 'Road safety infrastructure project', notes: 'Infrastructure intervention improving road safety and reducing traffic fatalities.' }
    ] } })
  });
  assert.ok(result.candidates.some(candidate => /traffic safety enforcement/i.test(candidate.name)));
  assert.ok(result.candidates.some(candidate => /road safety infrastructure/i.test(candidate.name)));
  assert.ok(result.candidates.every(candidate => candidate.discovery.leadOnly === true));
  assert.equal(result.recommendationEligible, false);
});

test('CKAN query construction remains HTTPS and bounded', () => {
  const url = new URL(buildCkanSearchUrl(SOURCE, 'reduce violent crime', { rows: 25 }));
  assert.equal(url.protocol, 'https:');
  assert.equal(url.searchParams.get('q'), 'reduce violent crime');
  assert.equal(url.searchParams.get('rows'), '25');
  assert.throws(() => buildCkanSearchUrl(SOURCE, 'crime', { rows: 101 }), /page-size-invalid/);
});


test('legacy intervention classes are a coverage guard, not synthetic candidates', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const coverage = mod.interventionClassCoverage('reduce violent crime', 'municipal', [
    { name: 'Focused deterrence program', discoveryText: 'focused deterrence for serious violence' },
    { name: 'Community violence intervention', discoveryText: 'community violence intervention' }
  ]);
  assert.ok(coverage.expectedClasses.length > 0);
  assert.ok(coverage.representedClasses.some(name => /focused deterrence/i.test(name)));
  assert.ok(coverage.missingClasses.length > 0);
  const queries = mod.buildDiscoveryQueries('reduce violent crime', 'municipal');
  assert.ok(queries.length <= mod.DISCOVERY_MAX_QUERIES_PER_SOURCE);
  assert.ok(queries.some(q => /hot-spots policing|problem-oriented policing|victim services|justice-system diversion|focused deterrence/i.test(q)));
});


test('production actionability accepts description-supported interventions without hiding title-only weakness', () => {
  const title = 'Waste';
  const description = 'A household food waste prevention program that provides compost bins and collection service.';
  assert.equal(isActionableInterventionTitle(title, description), false, 'title-only diagnostic should remain strict');
  assert.equal(isActionableInterventionTitle(title, description, { allowDescriptionSignals: true }), true, 'production gate should accept concrete description-supported action');
  assert.equal(isActionableInterventionTitle('Household compost collection service', 'Weekly collection of food scraps'), true, 'concrete title should pass title-only');
  assert.equal(isActionableInterventionTitle('Waste', 'General information about household waste and recycling trends.', { allowDescriptionSignals: true }), false, 'generic description must not create an intervention');
  assert.equal(isActionableInterventionTitle('Waste statistics report', 'A household food waste prevention program that provides compost bins.', { allowDescriptionSignals: true }), false, 'artifact rejection must take precedence over description signals');
});

test('traffic congestion discovery reserves active transportation and transit mechanisms', () => {
  const { buildDiscoveryQueries, taxonomyTerms } = require('../js/source-driven-intervention-discovery');
  const terms = taxonomyTerms('reduce traffic congestion', 'municipal');
  assert.ok(terms.includes('active transportation'));
  assert.ok(terms.includes('transit service'));
  assert.ok(terms.includes('education enforcement'));
  const queries = buildDiscoveryQueries('reduce traffic congestion', 'municipal');
  assert.ok(queries.some(query => /reduce traffic congestion active transportation/i.test(query)));
  assert.ok(queries.some(query => /reduce traffic congestion transit service/i.test(query)));
});

test('concrete traffic-management options pass the actionable-intervention gate', () => {
  const { isActionableInterventionTitle } = require('../js/source-driven-intervention-discovery');
  for (const title of ['Traffic signal timing', 'Adaptive signal control', 'Signal timing', 'Congestion pricing']) {
    assert.equal(isActionableInterventionTitle(title), true, title + ' is a concrete transport intervention');
  }
  assert.equal(isActionableInterventionTitle('Traffic congestion'), false, 'the problem outcome itself is not an intervention');
});

test('intervention extraction rejects administrative artifacts that masquerade as interventions', () => {
  const { isActionableInterventionTitle, classifyCkanRecord } = require('../js/source-driven-intervention-discovery');
  assert.equal(isActionableInterventionTitle('Audit of staffing and classification service delivery'), false);
  assert.equal(isActionableInterventionTitle('Regulatory Casework Review 2026'), false);
  assert.equal(isActionableInterventionTitle('Funding allocations for Seniors Active Living Centre programs'), false);
  assert.equal(isActionableInterventionTitle('Digital Inclusion Innovation Fund'), true);
  assert.equal(classifyCkanRecord({ title: 'Audit of staffing and classification service delivery', notes: 'Audit report.' }).accepted, false);
});

test('intervention precision rejects administrative program records without rejecting real interventions', () => {
  const { isActionableInterventionTitle } = require('../js/source-driven-intervention-discovery');
  assert.equal(isActionableInterventionTitle('Implementing nuclear regulatory taskforce review: letter from Philip Duffy to Chancellor of the Exchequer'), false);
  assert.equal(isActionableInterventionTitle('GC HR and Pay - Program Management Committee, 2025 Jan to Jun'), false);
  assert.equal(isActionableInterventionTitle('Nationally Significant Infrastructure Projects: Pre-Application Advice on Environmental Impact Assessment'), false);
  assert.equal(isActionableInterventionTitle('Grow With Wyre Woodland Improvement Grant Project Area'), false);
  assert.equal(isActionableInterventionTitle('Preventive Maintenance Program'), true);
  assert.equal(isActionableInterventionTitle('Stormwater Infrastructure Project'), true);
  assert.equal(isActionableInterventionTitle('Community Violence Intervention Program'), true);
});

test('missing-class discovery is stratified across relevant workspace domains', () => {
  const { missingInterventionClassSearchQueries } = require('../js/source-driven-intervention-discovery');
  const queries = missingInterventionClassSearchQueries('reduce traffic fatalities', 'municipal', []);
  assert.ok(queries.length > 1);
  assert.ok(queries.some(q => /road engineering|traffic calming|speed management/i.test(q)));
  assert.ok(queries.some(q => /maintenance|renewal|replacement|infrastructure/i.test(q)));
});

test('nonmunicipal workspaces expose distinct intervention coverage rather than municipal fallback', () => {
  const { legacyClassTerms } = require('../js/source-driven-intervention-discovery');
  const business = legacyClassTerms('reduce employee burnout', 'business');
  const community = legacyClassTerms('improve community accessibility', 'community');
  const research = legacyClassTerms('study infrastructure interventions', 'research');
  const enterprise = legacyClassTerms('reduce cybersecurity incident risk', 'enterprise');
  assert.ok(business.some(term => /manager training|employee assistance|flexible scheduling/i.test(term)));
  assert.ok(community.some(term => /accessible design|assistive technology|inclusive service/i.test(term)));
  assert.ok(research.some(term => /capital intervention|infrastructure retrofit|asset renewal/i.test(term)));
  assert.ok(enterprise.some(term => /zero trust|multi factor authentication|endpoint detection/i.test(term)));
});

test('business and enterprise operational profiles cover cross-industry intervention mechanisms', () => {
  const { taxonomyTerms, missingInterventionClassSearchQueries } = require('../js/source-driven-intervention-discovery');
  const cases = [
    ['reduce spoilage in regional food distribution', 'business', 'cold chain monitoring'],
    ['reduce delivery emissions for urban retailers', 'business', 'electric delivery vehicles'],
    ['improve retention of frontline public works employees', 'business', 'frontline employee retention'],
    ['improve completion rates for adult skills programmes', 'business', 'adult learner persistence'],
    ['improve retention of rural healthcare staff', 'business', 'rural workforce retention'],
    ['reduce maintenance downtime in regional water utilities', 'enterprise', 'condition based maintenance'],
    ['improve reliability of local disaster communications', 'enterprise', 'redundant communications networks'],
    ['improve completion rates for adult skills programmes', 'enterprise', 'adult learner persistence'],
    ['improve retention of frontline public works employees', 'enterprise', 'frontline employee retention']
  ];
  for (const [problem, workspace, expectedMechanism] of cases) {
    const terms = taxonomyTerms(problem, workspace);
    assert.ok(terms.includes(expectedMechanism), `${workspace} profile missing ${expectedMechanism} for: ${problem}`);
    assert.ok(expectedInterventionFamilies(problem, workspace).length > 0, `${workspace} profile did not map to an expected intervention family for: ${problem}`);
    const searches = missingInterventionClassSearchQueries(problem, workspace, []);
    assert.ok(searches.some(query => query.toLowerCase().includes(expectedMechanism)), `bounded retrieval plan omitted ${expectedMechanism} for: ${problem}`);
  }
});

test('business mechanism profiles retain bounded query volume', () => {
  const { missingInterventionClassSearchQueries, DISCOVERY_MAX_QUERIES_PER_SOURCE } = require('../js/source-driven-intervention-discovery');
  const problems = [
    ['reduce spoilage in regional food distribution', 'business'],
    ['reduce delivery emissions for urban retailers', 'business'],
    ['improve retention of frontline public works employees', 'business'],
    ['improve completion rates for adult skills programmes', 'business'],
    ['improve retention of rural healthcare staff', 'business'],
    ['reduce maintenance downtime in regional water utilities', 'enterprise'],
    ['improve reliability of local disaster communications', 'enterprise']
  ];
  for (const [problem, workspace] of problems) {
    const queries = missingInterventionClassSearchQueries(problem, workspace, []);
    assert.ok(queries.length > 0, `no mechanism queries generated for: ${problem}`);
    assert.ok(queries.length <= 8 && queries.length <= DISCOVERY_MAX_QUERIES_PER_SOURCE, `profile exceeded bounded discovery for: ${problem}`);
  }
});

test('class-level missing-option expansion is bounded and source-backed', async () => {
  const { discoverSourceDrivenInterventions, DISCOVERY_MAX_QUERIES_PER_SOURCE } = require('../js/source-driven-intervention-discovery');
  const seen = [];
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce traffic fatalities',
    jurisdiction: 'CA',
    sources: [{
      sourceId: 'ca-program-discovery',
      provider: 'Government of Canada Open Government Portal',
      jurisdiction: 'CA',
      domain: 'intervention-universe',
      tier: 'official_machine_readable',
      accessMethod: 'ckan-action-api',
      url: 'https://open.canada.ca/data/en/api/3/action/package_search?q='
    }],
    fetchImpl: async url => {
      const q = new URL(url).searchParams.get('q');
      seen.push(q);
      if (/road engineering|maintenance|renewal|replacement/i.test(q)) {
        return mockResponse({ result: { results: [{
          id: 'class-expansion',
          title: 'Road safety infrastructure project',
          notes: 'Infrastructure project improving road safety and reducing traffic fatalities.'
        }] } });
      }
      return mockResponse({ result: { results: [{
        id: 'traffic-enforcement',
        title: 'Traffic safety enforcement program',
        notes: 'Municipal enforcement intervention for road safety.'
      }] } });
    }
  });
  assert.ok(result.candidates.some(candidate => /road safety infrastructure/i.test(candidate.name)));
  assert.ok(result.interventionUniverse.diagnosticCounts.missingOptionSearchUsed);
  assert.ok(result.sourceSearches[0].queriesAttempted <= DISCOVERY_MAX_QUERIES_PER_SOURCE);
  assert.ok(seen.length <= DISCOVERY_MAX_QUERIES_PER_SOURCE);
});


test('semantic relevance rejects same-domain decoys that do not address the decision problem', () => {
  const { interventionMatchesProblem } = require('../js/source-driven-intervention-discovery');
  assert.equal(
    interventionMatchesProblem('improve emergency response coordination', { name: 'NSW Climate Change Fund 2015-2016' }, 'enterprise'),
    false
  );
  assert.equal(
    interventionMatchesProblem('reduce regulatory compliance delays', { name: 'Measures to improve local audit delays' }, 'enterprise'),
    false
  );
  assert.equal(
    interventionMatchesProblem('reduce urban flooding', { name: 'Stormwater Infrastructure Project' }, 'municipal'),
    true
  );
  assert.equal(
    interventionMatchesProblem('reduce violent crime', { name: 'Community Violence Intervention Program' }, 'municipal'),
    true
  );
});

test('municipal worker-displacement recall anchors reach the bounded source-query slice', () => {
  const { buildDiscoveryQueries } = require('../js/source-driven-intervention-discovery');
  const queries = buildDiscoveryQueries('reduce worker displacement', 'municipal');
  assert.ok(queries.slice(0, 8).some(query => /redeployment|worker transition|displacement support|reskilling/i.test(query)));
});


test('discovery query budget preserves mechanism and administrative pivots alongside recall anchors', () => {
  const { buildDiscoveryQueries } = require('../js/source-driven-intervention-discovery');
  const queries = buildDiscoveryQueries('reduce cybersecurity incident risk', 'enterprise');
  assert.ok(queries.length <= 18);
  assert.ok(queries.some(query => /zero trust|multi factor authentication|endpoint detection/i.test(query)));
  assert.ok(queries.some(query => /process improvement|service modernization|operational controls|change management/i.test(query)));
  assert.ok(queries.some(query => /procurement|contract|implementation program|operating model|service delivery model/i.test(query)));
});

test('business problem profiles use problem-specific classes for energy, hiring and delivery', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const energy = mod.legacyClassTerms('reduce energy costs', 'business');
  assert.ok(energy.includes('energy efficiency retrofits'));
  assert.ok(energy.includes('energy procurement and contract optimization'));
  assert.ok(!energy.includes('customer retention program'));
  const hiring = mod.legacyClassTerms('improve hiring success', 'business');
  assert.ok(hiring.includes('skills-based hiring'));
  assert.ok(hiring.includes('structured interviews'));
  assert.ok(!hiring.includes('retention program'));
  const delivery = mod.legacyClassTerms('reduce delivery delays', 'business');
  assert.ok(delivery.includes('route optimization'));
  assert.ok(delivery.includes('carrier diversification'));
  assert.ok(delivery.includes('delivery capacity planning'));
  for (const [problem, classes] of [
    ['reduce energy costs', energy],
    ['improve hiring success', hiring],
    ['reduce delivery delays', delivery]
  ]) {
    const queries = mod.missingInterventionClassSearchQueries(problem, 'business', []);
    assert.ok(queries.length >= 6 && queries.length <= 8, 'business profiles must search a broad, bounded slice of their intervention classes');
    assert.ok(classes.length >= 9, 'coverage must retain the complete intervention profile');
    assert.ok(queries.some(query => /utility bill assistance|home energy assistance|work-sample assessments|dispatch optimization|warehouse process automation/i.test(query)), 'search must include concrete intervention mechanisms beyond generic profile labels');
    assert.ok(queries.every(query => query.startsWith(problem + ' ')));
    assert.ok(!queries.some(query => /customer retention|generic retention/i.test(query)));
  }
});

test('business economic taxonomy covers small-business survival financing and continuity options', () => {
  const terms = taxonomyTerms('improve small business survival', 'business');
  for (const term of [
    'small business grant',
    'small business loan',
    'small business financing',
    'business continuity support',
    'business retention program',
    'business advisory service'
  ]) assert.ok(terms.includes(term), 'missing business survival taxonomy term: ' + term);
});

test('business discovery preserves implementation pivots for arbitrary operational problems', () => {
  const { buildDiscoveryQueries } = require('../js/source-driven-intervention-discovery');
  const queries = buildDiscoveryQueries('improve small business survival', 'business');
  assert.ok(queries.some(query => /business grant|working capital|business retention|business program/i.test(query)));
  assert.ok(queries.some(query => /process redesign|workflow automation|operational improvement/i.test(query)));
});


test('semantic relevance does not promote generic source records whose descriptions merely echo the problem', () => {
  const { interventionMatchesProblem } = require('../js/source-driven-intervention-discovery');
  const decoys = [
    ['improve knowledge transfer between teams', 'UK Prosperity Fund: Turkey'],
    ['improve knowledge transfer between teams', 'Funding to accelerate your knowledge assets towards the market'],
    ['reduce cloud infrastructure costs', 'Iqaluit, Nunavut (CYFB) Enhanced Site for Canadian Arctic Weather Science (CAWS) Project'],
    ['reduce cloud infrastructure costs', 'Asset management practices for publicly owned wastewater assets'],
    ['reduce cloud infrastructure costs', 'Treatment of oil sands process-affected waters using a pilot-scale hybrid constructed wetland'],
    ['reduce cloud infrastructure costs', 'Indigenous Justice Program']
  ];
  for (const [problem, name] of decoys) {
    assert.equal(
      interventionMatchesProblem(problem, {
        name,
        discoveryText: name + ' is a project or program record mentioning ' + problem
      }, problem.includes('cloud') ? 'enterprise' : 'enterprise'),
      false,
      problem + ': leaked decoy ' + name
    );
  }
  assert.equal(
    interventionMatchesProblem('reduce cloud infrastructure costs', {
      name: 'Cloud workload rightsizing and capacity optimization',
      discoveryText: 'Operational service that reduces cloud infrastructure costs through workload rightsizing.'
    }, 'enterprise'),
    true
  );
});

test('discovery attempts account for candidates removed by semantic relevance filtering', async () => {
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce violent crime',
    jurisdiction: 'CA',
    sources: [SOURCE],
    fetchImpl: async () => mockResponse({ result: { results: [
      { id: 'trees-1', title: 'Home energy assistance program', notes: 'Provides utility bill assistance for households.' }
    ] } })
  });
  const search = result.sourceSearches.find(item => item.sourceId === SOURCE.sourceId);
  assert.ok(search);
  const first = search.attempts[0];
  assert.ok(first.recordsConsidered > 0);
  assert.ok(first.extractedCandidates > 0);
  assert.ok(first.rejectedByRelevance > 0);
  assert.equal(first.candidatesReturned, 0);
  assert.equal(first.extractedCandidates, first.rejectedByRelevance + first.candidatesReturned);
});

test('discovery attempts report record-level extraction rejection reasons', async () => {
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce violent crime',
    jurisdiction: 'CA',
    sources: [SOURCE],
    fetchImpl: async () => mockResponse({ result: { results: [
      { id: 'crime-dashboard', title: 'Violent crime statistics dashboard', notes: 'A dashboard of reported incidents.' },
      { id: 'energy-assistance', title: 'Home energy assistance program', notes: 'Provides utility bill assistance for households.' }
    ] } })
  });
  const search = result.sourceSearches.find(item => item.sourceId === SOURCE.sourceId);
  assert.ok(search);
  const first = search.attempts[0];
  assert.equal(first.extractionDiagnostics.recordsSeen, 2);
  assert.equal(first.extractionDiagnostics.candidatesExtracted, first.extractedCandidates);
  assert.equal(first.extractionDiagnostics.recordsWithCandidates, 1);
  assert.ok(Object.values(first.extractionDiagnostics.rejectionReasons).reduce((sum, count) => sum + count, 0) >= 1);
  assert.equal(first.extractedCandidates, 1);
  assert.equal(first.rejectedByRelevance, 1);
  assert.equal(first.candidatesReturned, 0);
});

test('GOV.UK discovery diagnostics count the provider results array correctly', async () => {
  const result = await discoverSourceDrivenInterventions({
    problem: 'reduce violent crime',
    jurisdiction: 'UK',
    sources: [GOVUK_SOURCE],
    fetchImpl: async () => mockResponse({ results: [
      { title: 'Home energy assistance program', description: 'Provides utility bill assistance for households.', link: '/home-energy-assistance' }
    ] })
  });
  const search = result.sourceSearches.find(item => item.sourceId === GOVUK_SOURCE.sourceId);
  assert.ok(search);
  const first = search.attempts[0];
  assert.equal(first.recordsConsidered, 1);
  assert.equal(first.extractionDiagnostics.recordsSeen, 1);
  assert.equal(first.extractedCandidates, 1);
  assert.equal(first.rejectedByRelevance, 1);
  assert.equal(first.candidatesReturned, 0);
});

test('CKAN description extraction recovers explicit interventions from report-like records', () => {
  const leads = extractCkanInterventionLeads({ result: { results: [
    { id: 'crime-dashboard', title: 'Violent crime statistics dashboard', notes: 'The city operates a focused deterrence program and community violence intervention for high-risk groups.' }
  ] } }, SOURCE, 'reduce violent crime', 'municipal');
  assert.ok(leads.some(lead => /focused deterrence/i.test(lead.name)));
  assert.ok(leads.some(lead => /community violence intervention/i.test(lead.name)));
  assert.ok(leads.every(lead => !/statistics dashboard/i.test(lead.name)));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('GOV.UK description extraction recovers explicit interventions from report-like records', () => {
  const leads = extractGovUkInterventionLeads({ results: [
    { title: 'Violent crime statistics dashboard', description: 'The city operates a focused deterrence program and community violence intervention for high-risk groups.', link: '/crime-statistics-dashboard' }
  ] }, GOVUK_SOURCE, 'reduce violent crime', 'municipal');
  assert.ok(leads.some(lead => /focused deterrence/i.test(lead.name)));
  assert.ok(leads.some(lead => /community violence intervention/i.test(lead.name)));
  assert.ok(leads.every(lead => !/statistics dashboard/i.test(lead.name)));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('description-led intervention extraction retains service and programme records without an action verb', () => {
  const ckanLeads = extractCkanInterventionLeads({ result: { results: [
    { id: 'community-violence-service', title: 'Violent crime statistics dashboard', notes: 'A community violence intervention programme serving people at highest risk.' }
  ] } }, SOURCE, 'reduce violent crime', 'municipal');
  assert.ok(ckanLeads.some(lead => /community violence intervention/i.test(lead.name)));

  const govUkLeads = extractGovUkInterventionLeads({ results: [
    { title: 'Violent crime statistics dashboard', description: 'A community violence intervention programme serving people at highest risk.', link: '/community-violence-intervention' }
  ] }, GOVUK_SOURCE, 'reduce violent crime', 'municipal');
  assert.ok(govUkLeads.some(lead => /community violence intervention/i.test(lead.name)));
  assert.ok([...ckanLeads, ...govUkLeads].every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('OpenAlex query-backed relevance requires more than a generic single-token overlap', () => {
  const source = {
    sourceId: 'openalex-works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    url: 'https://api.openalex.org/works?search='
  };
  const abstractIndex = value => {
    const index = {};
    String(value).split(/\s+/).forEach((token, position) => {
      const key = token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
      if (!key) return;
      (index[key] ||= []).push(position);
    });
    return index;
  };

  const highwayPaper = extractOpenAlexInterventionLeads({
    results: [{
      id: 'https://openalex.org/W188470446',
      display_name: 'TRAFFIC CALMING OF STATE HIGHWAYS: APPLICATION NEW ENGLAND',
      abstract_inverted_index: abstractIndex(
        'This study evaluates traffic calming of arterials and acceptance of traffic-calming measures. In North America, traffic calming has occurred as a byproduct of mobility improvements, including constructing roundabouts. The study discusses construction of humps and chokers on arterials.'
      )
    }]
  }, source, 'reduce construction permitting delays', 'municipal',
  'reduce construction permitting delays traffic calming');

  assert.ok(!highwayPaper.some(lead => lead.name === 'traffic calming'),
    'the word construction in a highway-safety paper must not satisfy construction-permitting relevance');

  const energyPaper = extractOpenAlexInterventionLeads({
    results: [{
      id: 'https://openalex.org/W4394687006',
      display_name: 'Solar Pathways in Federal Energy Assistance Programs: Expanding the Low-Income Home Energy Assistance Program (LIHEAP) and the Weatherization Assistance Program',
      abstract_inverted_index: abstractIndex(
        'The Low-Income Home Energy Assistance Program and Weatherization Assistance Program help households reduce their energy costs. LIHEAP provides direct assistance to cover energy costs, while weatherization measures reduce energy use and energy bills.'
      )
    }]
  }, source, 'reduce energy costs', 'business',
  'reduce energy costs home energy assistance');

  assert.ok(energyPaper.some(lead => lead.name === 'home energy assistance'),
    'a paper explicitly describing assistance that reduces energy bills must remain a valid lead');
  assert.ok(energyPaper.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});


test('Data.gov Catalog API v4 search maps documented records and cursor parameters', () => {
  const mod=require('../js/source-driven-intervention-discovery');
  const source={sourceId:'us-open-data-program-discovery',provider:'Data.gov',jurisdiction:'US',domain:'intervention-universe',tier:'official_machine_readable',url:'https://api.gsa.gov/technology/datagov/v4/search'};
  const url=new URL(mod.buildDataGovSearchUrl(source,'reduce coastal flood damage',{rows:25,after:'next-page-token'}));
  assert.equal(url.hostname,'api.gsa.gov');
  assert.equal(url.pathname,'/technology/datagov/v4/search');
  assert.equal(url.searchParams.get('q'),'reduce coastal flood damage');
  assert.equal(url.searchParams.get('per_page'),'25');
  assert.equal(url.searchParams.get('after'),'next-page-token');
  const leads=mod.extractDataGovInterventionLeads({after:'next-page-token',results:[{identifier:'d1',landingPage:'https://example.gov/flood-program',publisher:'Federal Emergency Management Agency',title:'Flood Mitigation Assistance Program',description:'A program that funds flood mitigation projects and floodproofing for properties.',keyword:['flood','mitigation']}]},source,'reduce coastal flood damage','municipal');
  assert.ok(leads.some(lead=>/flood mitigation assistance/i.test(lead.name)));
  assert.ok(leads.every(lead=>lead.discovery.leadOnly===true&&lead.discovery.effectsImported===false));
  assert.ok(leads.some(lead => lead.discovery.datasetId === 'd1'), 'the stable Data.gov identifier must be retained as the dataset provenance ID');
  assert.ok(leads.every(lead => lead.discovery.externalId === 'https://example.gov/flood-program'), 'the Data.gov landing page must be retained as the external provenance URL');
});

test('Data.gov discovery follows cursor pagination and aggregates bounded result pages', async () => {
  const { retrieveDataGovSearchPages } = require('../js/source-driven-intervention-discovery');
  const source = { sourceId: 'us-open-data-program-discovery', provider: 'Data.gov', jurisdiction: 'US', domain: 'intervention-universe', tier: 'official_machine_readable', url: 'https://api.gsa.gov/technology/datagov/v4/search' };
  const requested = [];
  const result = await retrieveDataGovSearchPages({
    source, query: 'reduce coastal flood damage', rows: 1,
    fetchImpl: async url => {
      const parsed = new URL(url);
      requested.push(parsed.searchParams.get('after'));
      return requested.length === 1
        ? mockResponse({ results: [{ identifier: 'd1', title: 'Flood Mitigation Assistance Program', landingPage: 'https://example.gov/flood' }], after: 'cursor-page-2' })
        : mockResponse({ results: [{ identifier: 'd2', title: 'Floodproofing Assistance Program', landingPage: 'https://example.gov/floodproofing' }] });
    }
  });
  assert.deepEqual(requested, [null, 'cursor-page-2'], 'the next cursor must be passed to the following request');
  assert.equal(result.pagesFetched, 2);
  assert.equal(result.paginationComplete, true);
  assert.equal(result.retrieval.pageCount, 2);
  assert.equal(result.payload.value.results.length, 2);
  assert.deepEqual(result.payload.value.results.map(row => row.identifier), ['d1', 'd2']);
});

test('FEMA v4 retrieval falls back to v3 only after an upstream 404', async () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const source = {
    sourceId: 'fema-hma-projects',
    provider: 'FEMA OpenFEMA Hazard Mitigation Assistance Projects',
    jurisdiction: 'US',
    domain: 'intervention-universe',
    tier: 'official_machine_readable',
    url: 'https://www.fema.gov/api/open/v4/HazardMitigationAssistanceProjects'
  };
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    if (requested.length === 1) {
      return {
        status: 404,
        ok: false,
        headers: { get: () => null },
        text: async () => 'not found'
      };
    }
    const body = Buffer.from(JSON.stringify({ HazardMitigationAssistanceProjects: [] }));
    return {
      status: 200,
      ok: true,
      headers: { get: (name) => name === 'content-type' ? 'application/json' : null },
      arrayBuffer: async () => body
    };
  };
  const snapshot = await mod.retrieveFemaMitigationSnapshot({
    source,
    fetchImpl,
    providerRequestSlot: async () => () => {}
  });
  assert.equal(new URL(requested[0]).pathname, '/api/open/v4/HazardMitigationAssistanceProjects');
  assert.equal(new URL(requested[1]).pathname, '/api/open/v3/HazardMitigationAssistanceProjects');
  assert.equal(snapshot.retrieval.apiVersionFallback, true);
  assert.equal(snapshot.retrieval.primaryUrl, requested[0]);
  assert.equal(snapshot.retrieval.status, 200);
});

test('FEMA v4 and v3 failures retain both attempted URLs and provider statuses', async () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const source = {
    sourceId: 'fema-hma-projects',
    provider: 'FEMA OpenFEMA Hazard Mitigation Assistance Projects',
    jurisdiction: 'US',
    domain: 'intervention-universe',
    tier: 'official_machine_readable',
    url: 'https://www.fema.gov/api/open/v4/HazardMitigationAssistanceProjects'
  };
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    return {
      status: 404,
      ok: false,
      headers: { get: () => null },
      text: async () => 'not found'
    };
  };
  await assert.rejects(
    mod.retrieveFemaMitigationSnapshot({
      source,
      fetchImpl,
      providerRequestSlot: async () => () => {}
    }),
    error => {
      assert.equal(error.status, 404);
      assert.equal(error.requestedUrl, requested[1]);
      assert.equal(error.primaryUrl, requested[0]);
      assert.deepEqual(error.femaAttempts.map(attempt => attempt.url), requested);
      assert.deepEqual(error.femaAttempts.map(attempt => attempt.status), [404, 404]);
      return true;
    }
  );
  assert.equal(requested.length, 2);
});

test('FEMA flood mitigation projects are mapped to concrete, lead-only intervention options', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const source = { sourceId: 'fema-hma-projects', provider: 'FEMA OpenFEMA Hazard Mitigation Assistance Projects', jurisdiction: 'US', domain: 'intervention-universe', tier: 'official_machine_readable', url: 'https://www.fema.gov/api/open/v4/HazardMitigationAssistanceProjects' };
  const url = new URL(mod.buildFemaMitigationSearchUrl(source));
  assert.equal(url.pathname, '/api/open/v4/HazardMitigationAssistanceProjects');
  assert.equal(url.searchParams.get('$top'), '1000');
  const leads = mod.extractFemaMitigationInterventionLeads({ HazardMitigationAssistanceProjects: [
    { projectType: 'Acquisition', programArea: 'Flood Mitigation Assistance', projectIdentifier: 'FMA-001', state: 'Florida', county: 'Miami-Dade', projectAmount: 500000, numberOfProperties: 4 },
    { projectType: 'Elevation', programArea: 'Flood Mitigation Assistance', projectIdentifier: 'FMA-002', state: 'Louisiana', county: 'Orleans' },
    { projectType: 'Generators', programArea: 'Hazard Mitigation Grant Program', projectIdentifier: 'HMGP-003' }
  ] }, source, 'reduce coastal flood damage');
  assert.ok(leads.some(lead => /property acquisition and buyout/i.test(lead.name)));
  assert.ok(leads.some(lead => /building elevation/i.test(lead.name)));
  assert.equal(leads.length, 2, 'non-flood generator projects must not be promoted');
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
  assert.ok(leads.every(lead => mod.interventionMatchesProblem('reduce coastal flood damage', lead, 'municipal')));
});

test('FEMA semicolon-delimited project types preserve every explicit flood activity', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const source = {
    sourceId: 'fema-hma-projects',
    provider: 'FEMA OpenFEMA Hazard Mitigation Assistance Projects',
    jurisdiction: 'US',
    domain: 'intervention-universe',
    tier: 'official_machine_readable',
    url: 'https://www.fema.gov/api/open/v4/HazardMitigationAssistanceProjects'
  };
  const extractionDiagnostics = {};
  const leads = mod.extractFemaMitigationInterventionLeads({
    HazardMitigationAssistanceProjects: [{
      projectType: 'Acquisition; Drainage Improvement; Slope Stabilization; Green Infrastructure; Unknown Activity',
      programArea: 'FMA - Flood Mitigation Assistance',
      projectIdentifier: 'FMA-MULTI-001'
    }]
  }, source, 'reduce flood damage', extractionDiagnostics);
  assert.equal(extractionDiagnostics.recordsSeen, 1);
  assert.equal(extractionDiagnostics.multiActivityRecords, 1);
  assert.equal(extractionDiagnostics.activityValuesSeen, 5);
  assert.equal(extractionDiagnostics.recognizedActivities, 4);
  assert.equal(extractionDiagnostics.candidatesExtracted, 4);
  assert.deepEqual(extractionDiagnostics.unmatchedActivities, ['Unknown Activity']);
  const names = leads.map(lead => lead.name);
  assert.ok(names.some(name => /property acquisition and buyout/i.test(name)));
  assert.ok(names.some(name => /stormwater drainage improvements/i.test(name)));
  assert.ok(names.some(name => /slope and bank stabilization/i.test(name)));
  assert.ok(names.some(name => /green infrastructure and floodplain restoration/i.test(name)));
  assert.equal(new Set(leads.map(lead => lead.id)).size, leads.length,
    'multiple activities from one FEMA award need distinct candidate identifiers');
  assert.ok(leads.every(lead =>
    lead.discovery.leadOnly === true &&
    lead.discovery.effectsImported === false &&
    mod.interventionMatchesProblem('reduce flood damage', lead, 'municipal')
  ));
});

test('FEMA GO flood sources are selected and use their documented activity contracts', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const sources = mod.selectInterventionSources({ problem: 'reduce flood damage', jurisdiction: 'US' });
  const subapplications = sources.find(source => source.sourceId === 'fema-hma-subapplications');
  const inventories = sources.find(source => source.sourceId === 'fema-hma-project-site-inventories');
  assert.ok(subapplications, 'flood discovery must include FEMA GO HMA subapplications');
  assert.ok(inventories, 'flood discovery must include FEMA GO project site inventories');
  const subapplicationUrl = new URL(mod.buildFemaMitigationSearchUrl(subapplications));
  const inventoryUrl = new URL(mod.buildFemaMitigationSearchUrl(inventories));
  assert.equal(subapplicationUrl.pathname, '/api/open/v2/HmaSubapplications');
  assert.match(subapplicationUrl.searchParams.get('$select'), /primaryActivity/);
  assert.match(subapplicationUrl.searchParams.get('$select'), /primaryHazard/);
  assert.equal(inventoryUrl.pathname, '/api/open/v1/HmaSubapplicationsProjectSiteInventories');
  assert.match(inventoryUrl.searchParams.get('$select'), /primaryActivity/);
  assert.match(inventoryUrl.searchParams.get('$select'), /primaryHazard/);
});

test('FEMA GO activity records yield flood-specific, lead-only intervention options', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const subapplicationSource = SOURCE_REGISTRY.find(source => source.sourceId === 'fema-hma-subapplications');
  const inventorySource = SOURCE_REGISTRY.find(source => source.sourceId === 'fema-hma-project-site-inventories');
  const subapplicationDiagnostics = {};
  const inventoryDiagnostics = {};
  const subapplicationLeads = mod.extractFemaMitigationInterventionLeads({
    HmaSubapplications: [
      {
        primaryActivity: 'Floodproofing',
        secondaryActivity: 'Codes and standards',
        primaryHazard: 'Flood',
        program: 'Flood Mitigation Assistance',
        subapplicationIdentifier: 'FMA-GO-001',
        subapplicationTitle: 'Floodproofing and resilient building standards'
      },
      {
        primaryActivity: 'Wildfire management',
        primaryHazard: 'Wildfire',
        program: 'Hazard Mitigation Grant Program',
        subapplicationIdentifier: 'HMGP-WF-001'
      }
    ]
  }, subapplicationSource, 'reduce flood damage', subapplicationDiagnostics);
  const inventoryLeads = mod.extractFemaMitigationInterventionLeads({
    HmaSubapplicationsProjectSiteInventories: [
      {
        primaryActivity: 'Acquisition',
        secondaryActivity: 'Flood control',
        primaryHazard: 'Flood',
        subapplicationId: 'FMA-GO-002',
        projectSiteInventoryId: 1,
        county: 'Miami-Dade',
        stateAbbreviation: 'FL'
      },
      {
        primaryActivity: 'Elevation',
        primaryHazard: 'Flood',
        subapplicationId: 'FMA-GO-003',
        projectSiteInventoryId: 2
      },
      {
        primaryActivity: 'Wildfire management',
        primaryHazard: 'Wildfire',
        subapplicationId: 'HMGP-WF-002',
        projectSiteInventoryId: 3
      }
    ]
  }, inventorySource, 'reduce flood damage', inventoryDiagnostics);
  const allLeads = [...subapplicationLeads, ...inventoryLeads];
  assert.ok(subapplicationLeads.some(lead => /floodproofing/i.test(lead.name)));
  assert.ok(subapplicationLeads.some(lead => /floodplain management and land-use controls/i.test(lead.name)));
  assert.ok(inventoryLeads.some(lead => /property acquisition and buyout/i.test(lead.name)));
  assert.ok(inventoryLeads.some(lead => /building elevation/i.test(lead.name)));
  assert.equal(subapplicationDiagnostics.rowsExcludedByProgramFilter, 1);
  assert.equal(inventoryDiagnostics.rowsExcludedByProgramFilter, 1);
  assert.equal(allLeads.length, 5, 'non-flood FEMA GO activities must not be promoted');
  assert.ok(allLeads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
  assert.ok(allLeads.every(lead => mod.interventionMatchesProblem('reduce flood damage', lead, 'municipal')));
  assert.ok(inventoryLeads.every(lead => String(lead.discovery.externalId).startsWith('FMA-GO-')));
});

test('blocked baseline problems receive bounded, problem-specific recall queries', () => {
  const cases = [
    ['reduce customer churn', 'business', ['customer retention program', 'customer success management', 'customer loyalty program', 'customer onboarding program']],
    ['improve accessibility for customers with disabilities', 'business', ['accessible customer service', 'disability accommodation program', 'assistive technology for customers', 'accessible digital customer support']],
    ['evaluate ways to reduce hospital waiting times', 'research', ['appointment scheduling', 'patient flow management', 'triage redesign', 'discharge coordination']],
    ['study energy poverty interventions', 'research', ['home energy assistance', 'energy bill assistance', 'weatherization assistance', 'energy efficiency retrofit']],
    ['improve remote service delivery', 'municipal', ['remote service enablement', 'customer self-service', 'accessible digital channel', 'digital service access']]
  ];
  for (const [problem, workspace, expectedTerms] of cases) {
    const plan = buildDiscoveryQueryPlan(problem, workspace);
    const recallQueries = plan.filter(item => item.queryLayer === 'recall').map(item => item.query.toLowerCase());
    for (const term of expectedTerms) {
      assert.ok(recallQueries.includes(term), workspace + '/' + problem + ' must prioritize the controlled recall query: ' + term);
    }
  }
});

test('municipal remote-service delivery activates digital and public-service coverage and retrieval', () => {
  const problem = 'improve remote service delivery';
  const domains = inferWorkspaceDomains(problem, 'municipal');
  const families = expectedInterventionFamilies(problem, 'municipal');
  const plan = buildDiscoveryQueryPlan(problem, 'municipal');
  const recall = plan.filter(item => item.queryLayer === 'recall').map(item => item.query.toLowerCase());
  assert.ok(domains.includes('digitalAccess'));
  assert.ok(domains.includes('publicService'));
  assert.ok(families.includes('digital-access'));
  assert.ok(families.includes('public-service'));
  for (const term of ['remote service enablement','customer self-service','accessible digital channel','digital service access']) {
    assert.ok(recall.includes(term), 'remote-service retrieval must include ' + term);
  }
});

test('OpenAIRE public discovery does not require optional credentials', async () => {
  assert.equal(await isLiteratureSourceAvailable({ sourceId: 'openaire-graph' }, {}), true);
  assert.equal(await isLiteratureSourceAvailable({ sourceId: 'crossref-works' }, {}), true);
  assert.equal(await isLiteratureSourceAvailable({ sourceId: 'core-works' }, {}), false);
  assert.equal(await isLiteratureSourceAvailable({ sourceId: 'core-works' }, { CORE_API_KEY: 'test' }), false);
  assert.equal(await isLiteratureSourceAvailable({ sourceId: 'core-works' }, { CORE_API_KEY: 'test', CORE_COMMERCIAL_USE_APPROVED: 'true' }), true);
});

test('OpenAIRE intervention search uses stable Graph API v3 parameters', () => {
  const source = { sourceId: 'openaire-graph', url: 'https://api.openaire.eu/graph/v3/research-products' };
  const url = new URL(buildOpenAireInterventionSearchUrl(source, 'assisted digital service', { rows: 7 }));
  assert.equal(url.pathname, '/graph/v3/research-products');
  assert.equal(url.searchParams.get('search'), 'assisted digital service');
  assert.equal(url.searchParams.get('type'), 'publication');
  assert.equal(url.searchParams.get('page'), '1');
  assert.equal(url.searchParams.get('pageSize'), '7');
  assert.equal(url.searchParams.has('page_size'), false);
});

test('enterprise remote-service discovery uses direct controlled recall queries and classifies service mechanisms', () => {
  const problem = 'improve remote service delivery';
  const plan = buildDiscoveryQueryPlan(problem, 'enterprise');
  const recall = plan.filter(item => item.queryLayer === 'recall').map(item => item.query.toLowerCase());
  for (const term of ['assisted digital service','omnichannel service delivery','customer self-service','remote service enablement']) {
    assert.ok(recall.includes(term), 'enterprise recall must issue a direct query for ' + term);
  }
  const domains = inferWorkspaceDomains(problem, 'enterprise');
  assert.ok(domains.includes('publicService'));
  assert.ok(domains.includes('digitalAccess'));
  assert.deepEqual(expectedInterventionFamilies(problem, 'enterprise'), ['public-service','digital-access']);
  const classes = taxonomyTerms(problem, 'enterprise');
  for (const term of ['assisted digital service','omnichannel service delivery','digital service portal','online service delivery','service channel redesign']) {
    assert.ok(classes.includes(term), 'enterprise taxonomy must include ' + term);
    assert.ok(isActionableInterventionTitle(term), 'controlled service mechanism must be actionable: ' + term);
    const families = inferInterventionFamily(term);
    assert.ok(families.includes('public-service'), term + ' must map to public-service');
    assert.ok(families.includes('digital-access'), term + ' must map to digital-access');
  }
});

test('description extraction does not promote a topic-only overdose prevention label', () => {
  const leads = extractCkanInterventionLeads({ result: { results: [
    { id: 'overdose-topic-summary', title: 'Public health overview', notes: 'This overview discusses overdose prevention and naloxone distribution as topics but does not describe a delivery program.' }
  ] } }, SOURCE, 'study interventions for opioid overdose prevention', 'research');
  assert.ok(!leads.some(lead => /^overdose prevention$/i.test(lead.name)));
});

test('research workspace classifies energy poverty and hospital waiting-time domains', () => {
  const energyDomains = inferWorkspaceDomains('study energy poverty interventions', 'research');
  assert.ok(energyDomains.includes('economic'), 'energy poverty must be classified as an economic-affordability problem');
  assert.ok(energyDomains.includes('energy'), 'energy poverty must be classified in the energy domain');
  const hospitalDomains = inferWorkspaceDomains('evaluate ways to reduce hospital waiting times', 'research');
  assert.ok(hospitalDomains.includes('health'), 'hospital waiting times must retain health classification');
  assert.ok(hospitalDomains.includes('publicService'), 'hospital waiting times must also map to public-service delivery');
});

test('senior social-isolation decisions receive an expected health-service family for coverage measurement', () => {
  const families = expectedInterventionFamilies('reduce social isolation among seniors', 'community');
  assert.ok(families.includes('health-service'),
    'senior isolation must activate the health-service family so recovered peer-support and senior-program options can register coverage');
});

test('captured senior social-isolation programme records recover controlled interventions from descriptions', () => {
  const leads = extractCkanInterventionLeads({ result: { results: [
    {
      id: 'senior-active-living-centre-funding',
      title: 'Funding allocations for Seniors Active Living Centre programs in Ontario.',
      notes: 'Senior Active Living Centre programs provides in-person as well as virtual initiatives that help older adults, aged 50 and older keep fit, healthy, active, and connected to their community.'
    },
    {
      id: 'seniors-community-grants',
      title: 'Seniors Community Grants',
      notes: 'The Seniors Community Grants (SCG) List of Approved Projects contains a provincewide list of all current SCG recipients. Every year, the Ontario government provides hundreds of Seniors Community Grants ranging from $1,000 to $25,000. This program supports local, not-for-profit community groups and organizations to deliver programs and learning opportunities for Ontarians age 55+. This allows community groups across the province to offer a wide variety of activities to promote engagement, reduce isolation and promote healthy living.'
    },
    {
      id: 'social-support-table',
      title: 'Social support, by age group and sex, household population aged 12 and over',
      notes: 'This table contains population statistics describing social support by age group and sex.'
    }
  ] } }, SOURCE, 'reduce social isolation among seniors', 'community');

  const relevant = leads.filter(lead =>
    interventionMatchesProblem('reduce social isolation among seniors', lead, 'community')
  );
  assert.ok(relevant.some(lead => /senior active living centre/i.test(lead.name)),
    'the audited Senior Active Living Centre programme must be extracted from its description');
  assert.ok(relevant.some(lead => /seniors community grants/i.test(lead.name)),
    'the audited Seniors Community Grants programme must be retained as an intervention lead');
  assert.ok(!leads.some(lead => /social support, by age group/i.test(lead.name)),
    'a statistics table must not become an intervention');
  assert.ok(relevant.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});


test('US coastal-flood routing includes FEMA mitigation projects and uses one bounded acquisition', async () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const sources = mod.selectInterventionSources({ problem: 'reduce coastal flood damage', jurisdiction: 'US' });
  const fema = sources.find(source => source.sourceId === 'fema-hma-projects');
  assert.ok(fema, 'coastal flood problems must route to the official FEMA mitigation-project source');
  let calls = 0;
  const result = await mod.discoverSourceDrivenInterventions({
    problem: 'reduce coastal flood damage', jurisdiction: 'US', sources: [fema],
    fetchImpl: async url => {
      calls += 1;
      assert.match(url, /HazardMitigationAssistanceProjects/);
      return mockResponse({ HazardMitigationAssistanceProjects: [
        { projectType: 'Acquisition', programArea: 'Flood Mitigation Assistance', projectIdentifier: 'FMA-TEST-1' },
        { projectType: 'Elevation', programArea: 'Flood Mitigation Assistance', projectIdentifier: 'FMA-TEST-2' }
      ] });
    }
  });
  assert.equal(calls, 1, 'the FEMA catalogue is acquired once rather than fanned out over unrelated query variants');
  assert.ok(result.candidates.length >= 1);
  assert.ok(result.candidates.every(candidate => candidate.discovery.leadOnly === true && candidate.discovery.effectsImported === false));
});

test('Canadian post-testing programme reports do not yield historical programme names as interventions', () => {
  const leads = extractCkanInterventionLeads({
    result: { results: [{
      id: 'apprenticeship-grants-post-testing',
      title: 'Post testing of the 2010-2012 Apprenticeship Grants Campaign',
      notes: 'The Apprenticeship Incentive Grant is a federal grant program that was implemented in 2007 and provides taxable cash grants to registered apprentices.'
    }] }
  }, SOURCE, 'improve newcomer employment', 'community');
  assert.equal(leads.some(candidate => candidate.name.toLowerCase() === 'apprenticeship'), false);
});


test('Semantic Scholar provides a bounded public literature fallback with source-grounded abstracts', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'semantic-scholar-papers');
  assert.ok(source, 'Semantic Scholar must be in the governed source registry');
  const url = new URL(mod.buildSemanticScholarInterventionSearchUrl(source, 'hospital-waiting-times', { rows: 500 }));
  assert.equal(url.origin + url.pathname, 'https://api.semanticscholar.org/graph/v1/paper/search');
  assert.equal(url.searchParams.get('query'), 'hospital waiting times');
  assert.equal(url.searchParams.get('limit'), '100');
  assert.equal(url.searchParams.get('fields'), 'title,abstract,year,externalIds');
  const normalized = mod.normalizeSemanticScholarLiteraturePayload({ data: [{
    paperId: 'S2-PAPER-1', title: 'Mobile clinic access and emergency department overcrowding',
    abstract: 'This evaluation examines mobile clinic services and emergency department overcrowding.',
    externalIds: { DOI: '10.1234/example' }
  }] });
  assert.equal(normalized.results[0].id, 'S2-PAPER-1');
  assert.equal(normalized.results[0].doi, '10.1234/example');
  const leads = mod.extractSemanticScholarInterventionLeads(
    { data: [{ paperId: 'S2-PAPER-1', title: 'Mobile clinic access and emergency department overcrowding',
      abstract: 'This evaluation examines mobile clinic services and emergency department overcrowding.',
      externalIds: { DOI: '10.1234/example' } }] },
    source, 'reduce emergency department overcrowding', 'municipal',
    'reduce emergency department overcrowding mobile clinic'
  );
  assert.ok(leads.some(lead => lead.name === 'mobile clinic'));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});


test('high-volume intervention discovery skips OpenAIRE unless a registered service token is configured', async () => {
  const previousOpenAireToken = process.env.OPENAIRE_API_TOKEN;
  delete process.env.OPENAIRE_API_TOKEN;
  let openAireCalls = 0;
  await discoverSourceDrivenInterventions({
    problem: 'reduce wildfire smoke exposure',
    jurisdiction: 'CA',
    fetchImpl: async url => {
      if (new URL(url).hostname === 'api.openaire.eu') openAireCalls += 1;
      return mockResponse({ result: { results: [] } });
    }
  });
  if (previousOpenAireToken === undefined) delete process.env.OPENAIRE_API_TOKEN;
  else process.env.OPENAIRE_API_TOKEN = previousOpenAireToken;
  assert.equal(openAireCalls, 0, 'unauthenticated OpenAIRE must not be used in a high-volume battery');
});


test('CORE literature adapter builds bounded v3 work searches and normalizes metadata only', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'core-works');
  assert.ok(source, 'CORE must be registered as an international literature source');
  const url = new URL(mod.buildCoreInterventionSearchUrl(source, 'violent crime violence interruption', { rows: 500 }));
  assert.equal(url.origin + url.pathname, 'https://api.core.ac.uk/v3/search/works/');
  assert.equal(url.searchParams.get('q'), 'violent crime violence interruption');
  assert.equal(url.searchParams.get('limit'), '100');
  assert.equal(url.searchParams.get('offset'), '0');
  const normalized = mod.normalizeCoreLiteraturePayload({ results: [{
    id: 12345, doi: '10.1234/core-example',
    title: 'Community violence intervention and serious violence reduction',
    abstract: 'This evaluation examines community violence intervention programmes and their implementation.'
  }] });
  assert.equal(normalized.results[0].id, '12345');
  assert.equal(normalized.results[0].doi, '10.1234/core-example');
  assert.match(normalized.results[0].abstract_text, /implementation/);
  assert.equal(Object.hasOwn(normalized.results[0], 'full_text'), false,
    'the adapter must not import or retain CORE full text');
});

test('CORE literature extraction reuses the existing evidence relevance and actionability gates', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'core-works');
  const leads = mod.extractCoreInterventionLeads({ results: [{
    id: 456, doi: '10.4567/example',
    title: 'Community violence intervention programmes and serious violence reduction',
    abstract: 'The study evaluates community violence intervention and street outreach implementation to reduce violent crime in urban communities.'
  }] }, source, 'reduce violent crime', 'municipal', 'reduce violent crime community violence intervention');
  assert.ok(leads.some(lead => /community violence intervention/i.test(lead.name)));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('CORE is not called until both API credentials and commercial-use approval are explicitly configured', async () => {
  const previousKey = process.env.CORE_API_KEY;
  const previousApproval = process.env.CORE_COMMERCIAL_USE_APPROVED;
  delete process.env.CORE_API_KEY;
  delete process.env.CORE_COMMERCIAL_USE_APPROVED;
  let coreCalls = 0;
  try {
    await discoverSourceDrivenInterventions({
      problem: 'reduce violent crime', jurisdiction: 'CA',
      fetchImpl: async url => {
        if (new URL(url).hostname === 'api.core.ac.uk') coreCalls += 1;
        return mockResponse({ result: { results: [] } });
      }
    });
  } finally {
    if (previousKey === undefined) delete process.env.CORE_API_KEY;
    else process.env.CORE_API_KEY = previousKey;
    if (previousApproval === undefined) delete process.env.CORE_COMMERCIAL_USE_APPROVED;
    else process.env.CORE_COMMERCIAL_USE_APPROVED = previousApproval;
  }
  assert.equal(coreCalls, 0, 'CORE must remain gated until both required settings are present');
});


test('CORE retrieval requires approved commercial access and sends its API key as a bearer token', async () => {
  const { retrieve } = require('../js/data-acquisition');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'core-works');
  const previousKey = process.env.CORE_API_KEY;
  const previousApproval = process.env.CORE_COMMERCIAL_USE_APPROVED;
  let requestHeaders;
  const fetchImpl = async (_url, options) => {
    requestHeaders = options.headers;
    return mockResponse({ results: [] });
  };
  try {
    delete process.env.CORE_API_KEY;
    process.env.CORE_COMMERCIAL_USE_APPROVED = 'true';
    await assert.rejects(
      () => retrieve(source, { fetchImpl, providerRequestSlot: async () => () => {} }),
      /core-api-key-required/
    );
    process.env.CORE_API_KEY = 'test-core-token';
    delete process.env.CORE_COMMERCIAL_USE_APPROVED;
    await assert.rejects(
      () => retrieve(source, { fetchImpl, providerRequestSlot: async () => () => {} }),
      /core-commercial-use-not-approved/
    );
    process.env.CORE_COMMERCIAL_USE_APPROVED = 'true';
    await retrieve(source, { fetchImpl, providerRequestSlot: async () => () => {} });
    assert.equal(requestHeaders.authorization, 'Bearer test-core-token');
  } finally {
    if (previousKey === undefined) delete process.env.CORE_API_KEY;
    else process.env.CORE_API_KEY = previousKey;
    if (previousApproval === undefined) delete process.env.CORE_COMMERCIAL_USE_APPROVED;
    else process.env.CORE_COMMERCIAL_USE_APPROVED = previousApproval;
  }
});

test('PubMed biomedical fallback uses bounded global E-utilities search and extracts abstracts without promoting effects', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'pubmed-eutils');
  assert.equal(source.jurisdiction, 'international', 'PubMed indexes international literature, not only US studies');
  const url = new URL(mod.buildPubMedInterventionSearchUrl(source, 'opioid treatment retention', { rows: 500 }));
  assert.equal(url.searchParams.get('db'), 'pubmed');
  assert.equal(url.searchParams.get('retmode'), 'json');
  assert.equal(url.searchParams.get('retmax'), '30');
  assert.equal(url.searchParams.get('tool'), 'VIDIK');
  const normalized = mod.normalizePubMedXml(`<?xml version="1.0"?><PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>Community treatment and opioid recovery outcomes</ArticleTitle><Abstract><AbstractText Label="BACKGROUND">This study evaluates community treatment retention and recovery support.</AbstractText><AbstractText Label="METHODS">A controlled evaluation.</AbstractText></Abstract></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="doi">10.1234/pubmed</ArticleId></ArticleIdList></PubmedData></PubmedArticle>`);
  assert.equal(normalized.results.length, 1);
  assert.equal(normalized.results[0].id, '12345');
  assert.match(normalized.results[0].abstract_text, /controlled evaluation/);
  assert.equal(normalized.results[0].doi, '10.1234/pubmed');
  assert.equal(Object.hasOwn(normalized.results[0], 'full_text'), false);
});

test('PubMed is used only for health problems and remains jurisdiction-portable', async () => {
  const previousKey = process.env.NCBI_API_KEY;
  delete process.env.NCBI_API_KEY;
  const seen = [];
  try {
    await discoverSourceDrivenInterventions({
      problem: 'reduce violent crime', jurisdiction: 'CA',
      fetchImpl: async url => {
        if (new URL(url).hostname === 'eutils.ncbi.nlm.nih.gov') seen.push(url);
        return mockResponse({ esearchresult: { idlist: [] } });
      }
    });
    assert.equal(seen.length, 0, 'non-health problems must not trigger biomedical-only PubMed calls');
    await discoverSourceDrivenInterventions({
      problem: 'reduce opioid overdose deaths', jurisdiction: 'CA',
      fetchImpl: async url => {
        if (new URL(url).hostname === 'eutils.ncbi.nlm.nih.gov') seen.push(url);
        return mockResponse({ esearchresult: { idlist: [] } });
      }
    });
    assert.ok(seen.length > 0, 'PubMed should be eligible for biomedical problems in Canada');
    assert.ok(seen.every(url => new URL(url).searchParams.get('retmode') === 'json'));
  } finally {
    if (previousKey === undefined) delete process.env.NCBI_API_KEY;
    else process.env.NCBI_API_KEY = previousKey;
  }
});


test('targeted discovery pivots cover congestion, permitting, eviction, and research food gaps', () => {
  const { discoveryRecallTerms } = require('../js/source-driven-intervention-discovery');
  const congestion = discoveryRecallTerms('reduce traffic congestion', 'municipal');
  for (const term of ['congestion pricing', 'road pricing', 'parking pricing', 'intersection redesign']) {
    assert.ok(congestion.includes(term), 'congestion recall must include ' + term);
  }

  const permitting = discoveryRecallTerms('reduce construction permitting delays', 'municipal');
  for (const term of ['integrated case management', 'parallel permitting review', 'infrastructure sequencing', 'infrastructure coordination', 'development fee deferral', 'permit fee deferral', 'public land strategy']) {
    assert.ok(permitting.includes(term), 'permitting recall must include ' + term);
  }

  const eviction = discoveryRecallTerms('reduce eviction filings', 'municipal');
  for (const term of ['rent bank', 'tenant legal assistance', 'eviction mediation']) {
    assert.ok(eviction.includes(term), 'eviction recall must include ' + term);
  }

  const researchFood = discoveryRecallTerms('evaluate interventions for food insecurity', 'research');
  for (const term of ['income supplementation', 'school meal program', 'grocery subsidy']) {
    assert.ok(researchFood.includes(term), 'research food recall must include ' + term);
  }
});

test('distinct intervention families recognize congestion pricing, permit levers, and rent banks', () => {
  const { inferInterventionFamily } = require('../js/source-driven-intervention-discovery');
  assert.ok(inferInterventionFamily('congestion pricing').includes('economic-support'));
  assert.ok(inferInterventionFamily('permit fee deferral').includes('regulatory'));
  assert.ok(inferInterventionFamily('permit fee deferral').includes('economic-support'));
  assert.ok(inferInterventionFamily('permit infrastructure sequencing').includes('infrastructure'));
  assert.ok(inferInterventionFamily('rent bank').includes('economic-support'));
});

test('construction-permitting discovery admits complementary land-use, infrastructure, incentive, fee, and public-land interventions', () => {
  const { discoveryRecallTerms, interventionClassCoverage } = require('../js/source-driven-intervention-discovery');
  const problem = 'reduce construction permitting delays';
  const recall = discoveryRecallTerms(problem, 'municipal');
  for (const term of ['zoning reform', 'infrastructure sequencing', 'development incentives', 'development fees deferral', 'public land strategy',
    'certified professional program', 'phased permitting', 'concurrent application review',
    'delegated planning approvals', 'pre-approved building plans', 'AI plan precheck']) {
    assert.ok(recall.includes(term), 'construction-permitting recall must include ' + term);
  }

  const { inferInterventionFamily } = require('../js/source-driven-intervention-discovery');
  assert.ok(inferInterventionFamily('phased permitting').includes('regulatory'));
  assert.ok(inferInterventionFamily('concurrent application review').includes('infrastructure'));
  assert.ok(inferInterventionFamily('delegated planning approvals').includes('regulatory'));

  const verifiedMunicipalPractices = [
    'certified professional program',
    'phased permitting program',
    'concurrent application review program',
    'delegated planning approvals program',
    'pre-approved building plans program',
    'AI plan precheck program'
  ];
  for (const name of verifiedMunicipalPractices) {
    assert.equal(interventionMatchesProblem(problem, {
      name,
      discoveryText: 'A municipal development approvals practice designed to shorten construction permit review times.'
    }, 'municipal'), true, name + ' must remain eligible when a source record supports it');
  }

  const titles = [
    'zoning reform program',
    'development standards reform program',
    'permit process redesign program',
    'infrastructure sequencing program',
    'development incentives program',
    'development fees deferral program',
    'public land strategy program',
  ];
  for (const name of titles) {
    assert.equal(interventionMatchesProblem(problem, {
      name,
      discoveryText: 'A municipal intervention designed to shorten construction approval delays.'
    }, 'municipal'), true, name + ' must remain relevant to construction permitting');
  }
  assert.equal(interventionMatchesProblem(problem, {
    name: 'transit frequency',
    discoveryText: 'A transport programme with no permit-processing mechanism.'
  }, 'municipal'), false, 'unrelated mobility options must remain excluded');

  const coverage = interventionClassCoverage(problem, 'municipal', titles.map(name => ({ name })));
  assert.deepEqual(coverage.missingClasses, [], 'the distinct municipal permitting levers should cover the expected governance classes');
});

test('affordable-housing discovery includes community ownership and shared-equity delivery models', () => {
  const { discoveryRecallTerms, interventionClassCoverage, inferInterventionFamily } = require('../js/source-driven-intervention-discovery');
  const problem = 'increase access to affordable housing';
  const recall = discoveryRecallTerms(problem, 'community');
  for (const term of [
    'community land trust housing development',
    'community land trust acquisition',
    'shared-equity homeownership',
    'permanently affordable housing development',
    'community-owned affordable housing',
    'limited-equity cooperative housing',
    'community land trust',
    'housing cooperative',
    'shared equity housing'
  ]) {
    assert.ok(recall.includes(term), 'affordable-housing recall must include ' + term);
  }

  const candidate = {
    name: 'community land trust housing development program',
    discoveryText: 'A community-owned shared-equity model that acquires land and keeps homes permanently affordable.'
  };
  assert.equal(interventionMatchesProblem(problem, candidate, 'community'), true);
  assert.ok(inferInterventionFamily(candidate.name).includes('housing'));
  const coverage = interventionClassCoverage(problem, 'community', [candidate]);
  assert.ok(coverage.representedClasses.includes('community land trust'));
});

test('research food-security topic records are not treated as interventions', () => {
  assert.equal(interventionMatchesProblem('evaluate interventions for food insecurity', {
    name: 'food insecurity',
    discoveryText: 'Food security in London: headline findings from the Survey of Londoners.'
  }, 'research'), false);
  assert.equal(interventionMatchesProblem('evaluate interventions for food insecurity', {
    name: 'food voucher program',
    discoveryText: 'A targeted food voucher program for low-income households.'
  }, 'research'), true);
});


test('official DEWR apprenticeship support page yields bounded programme leads only for apprenticeship problems', async () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'au-dewr-apprenticeship-support');
  assert.ok(source, 'official DEWR apprenticeship source must be registered');
  const problem = 'improve apprentice completion in construction trades';
  const targetedPlan = buildDiscoveryQueryPlan(problem, 'business', 18);
  assert.ok(targetedPlan.some(item => item.query.includes('apprentice completion support')),
    'apprenticeship-specific recall must be represented in the bounded query plan');
  const selected = mod.selectInterventionSources({ problem, jurisdiction: 'AU' });
  assert.ok(selected.some(item => item.sourceId === source.sourceId), 'the Australian apprenticeship source must route to the relevant problem');
  const applicability = mod.buildApplicabilityAudit({ problem, jurisdiction: 'AU' });
  assert.ok(applicability.eligibleSources.includes(source.sourceId), 'the applicability audit must include the DEWR source');
  assert.ok(applicability.matchedSources.includes(source.sourceId), 'the applicability audit must show a tag match, not broad fallback');
  const unrelated = mod.selectInterventionSources({ problem: 'reduce traffic congestion', jurisdiction: 'AU' });
  assert.equal(unrelated.some(item => item.sourceId === source.sourceId), false, 'apprenticeship page must not be queried for unrelated problems');

  const html = `<!doctype html><html><body>
    <h1>Apprenticeship Support</h1>
    <p>The Australian Apprenticeships Incentive System supports Australian Apprentices and their employers by providing financial and non-financial support to increase commencements and completions.</p>
    <p>Government support will focus on priority occupations, ensuring that support is targeted to build skills in demand.</p>
    <p>The Department contracts Apprentice Connect Australia Providers to support employers and apprentices throughout their journey. A Provider is the first point of contact for apprentices, trainees and employers.</p>
    <a href="/guidelines/current">Download the Apprenticeship Incentive System Program Guidelines</a>
    <a href="/australian-apprenticeships/priority-list">Australian Apprenticeship Priority List</a>
  </body></html>`;
  const leads = extractDeWRApprenticeshipLeads(html, source, problem, 'business');
  const programmeLead = leads.find(item => item.name === 'Apprentice completion support');
  assert.ok(programmeLead, 'the official programme must be normalized to a problem-aligned intervention label');
  assert.equal(programmeLead.discovery.officialProgrammeName, 'Australian Apprenticeships Incentive System');
  assert.deepEqual(programmeLead.discovery.relatedDeliveryProviders, ['Apprentice Connect Australia Providers']);
  assert.equal(interventionMatchesProblem(problem, programmeLead, 'business'), true,
    'the source-backed completion-support lead must pass the ordinary relevance gate');
  assert.ok(leads.every(item => item.evidenceStatus === 'potential'));
  assert.ok(leads.every(item => item.discovery.leadOnly === true && item.discovery.effectsImported === false));
  assert.ok(leads.every(item => item.discovery.referenceUrls.some(ref => /guidelines|priority list/i.test(ref.label))));

  const obsolete = '<html><body>Australian Apprenticeships Incentives Program closed to new entrants on 1 July 2022.</body></html>';
  assert.equal(extractDeWRApprenticeshipLeads(obsolete, source, problem, 'business').length, 0,
    'the adapter must not resurrect the superseded pre-2022 incentive programme');

  let requests = 0;
  const bytes = Buffer.from(html);
  const result = await discoverSourceDrivenInterventions({
    problem, jurisdiction: 'AU', workspace: 'business', sources: [source],
    fetchImpl: async url => {
      requests += 1;
      assert.equal(url, source.url, 'the fixed official programme page must be fetched without query-string fan-out');
      return {
        ok: true, status: 200,
        headers: { get: key => key.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null },
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      };
    }
  });
  assert.equal(requests, 1, 'the source must be acquired once within its one-page request budget');
  assert.ok(result.candidates.some(item => item.name === 'Apprentice completion support'), JSON.stringify({ rawCandidateCount: result.rawCandidateCount, sourcesSelected: result.sourcesSelected, sourceSearches: result.sourceSearches }));
  assert.equal(result.recommendationEligible, false, 'programme leads must remain non-recommendation evidence');
});


test('GDELT public-web search builds bounded metadata-only queries and emits attributable lead-only candidates', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'gdelt-doc-search');
  assert.ok(source, 'GDELT must be registered as a global public-web discovery source');
  assert.equal(source.jurisdiction, 'international');
  assert.equal(source.tier, 'secondary_discovery');
  assert.match(source.license, /metadata only/i);
  assert.equal(source.queryLimit, 1, 'GDELT must remain at one query per case');

  const url = new URL(mod.buildGdeltInterventionSearchUrl(source, '"employee training completion" OR "training incentives"', { rows: 25 }));
  assert.equal(url.origin + url.pathname, 'https://api.gdeltproject.org/api/v2/doc/doc');
  assert.equal(url.searchParams.get('mode'), 'ArtList');
  assert.equal(url.searchParams.get('format'), 'json');
  assert.equal(url.searchParams.get('maxrecords'), '25');
  assert.equal(url.searchParams.get('timespan'), '3m');
  assert.equal(url.searchParams.get('sort'), 'HybridRel');
  assert.throws(() => mod.buildGdeltInterventionSearchUrl(source, 'training', { rows: 250 }), /page-size-invalid/);
  assert.throws(() => mod.buildGdeltInterventionSearchUrl(source, 'training', { timespan: '12y' }), /timespan-invalid/);

  const payload = {
    articles: [
      {
        title: 'New employee training incentives improve completion rates at regional firms',
        url: 'https://example.org/news/employee-training-incentives',
        domain: 'example.org',
        language: 'English',
        sourcecountry: 'United States',
        seendate: '20261223T120000Z'
      },
      {
        title: 'New employee training incentives improve completion rates at regional firms',
        url: 'http://example.org/insecure',
        domain: 'example.org',
        language: 'English',
        sourcecountry: 'United States'
      }
    ]
  };
  const normalized = mod.normalizeGdeltNewsPayload(payload);
  assert.equal(normalized.results.length, 2);
  assert.equal(normalized.results[0].abstract_text, '', 'GDELT adapter must not invent or retain article full text');
  const leads = mod.extractGdeltInterventionLeads(payload, source, 'increase employee training completion', 'business', '"employee training completion" OR "training incentives"');
  assert.ok(leads.some(lead => lead.name === 'training incentives'));
  assert.ok(leads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
  assert.ok(leads.every(lead => lead.discovery.sourceType === 'public-web-news-discovery'));
  const secureLead = leads.find(lead => lead.discovery.externalId === 'https://example.org/news/employee-training-incentives');
  assert.ok(secureLead.discovery.referenceUrls.some(reference => reference.url === 'https://example.org/news/employee-training-incentives'));
  assert.equal(secureLead.discovery.articleMetadata.domain, 'example.org');
  const insecureLead = leads.find(lead => lead.discovery.externalId === 'http://example.org/insecure');
  assert.deepEqual(insecureLead.discovery.referenceUrls, [], 'non-HTTPS article links must not be retained as references');
});


test('GDELT is used as a bounded public-web fallback after literature providers fail', async () => {
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'gdelt-doc-search');
  const previousCoreKey = process.env.CORE_API_KEY;
  const previousCoreApproval = process.env.CORE_COMMERCIAL_USE_APPROVED;
  const previousOpenAireId = process.env.OPENAIRE_CLIENT_ID;
  const previousOpenAireSecret = process.env.OPENAIRE_CLIENT_SECRET;
  const previousOpenAireToken = process.env.OPENAIRE_API_TOKEN;
  delete process.env.CORE_API_KEY;
  delete process.env.CORE_COMMERCIAL_USE_APPROVED;
  delete process.env.OPENAIRE_CLIENT_ID;
  delete process.env.OPENAIRE_CLIENT_SECRET;
  delete process.env.OPENAIRE_API_TOKEN;
  const requests = [];
  try {
    const result = await discoverSourceDrivenInterventions({
      problem: 'increase employee training completion',
      jurisdiction: 'US',
      workspace: 'business',
      sources: [source],
      fetchImpl: async url => {
        const parsed = new URL(url);
        requests.push(parsed.hostname);
        if (parsed.hostname === 'api.openalex.org' || parsed.hostname === 'api.crossref.org') {
          return { ok: false, status: 410, headers: { get: () => null } };
        }
        if (parsed.hostname === 'api.gdeltproject.org') {
          return mockResponse({ articles: [{
            title: 'Employers expand employee training incentives to improve completion rates',
            url: 'https://example.org/news/employee-training-incentives',
            domain: 'example.org',
            language: 'English',
            sourcecountry: 'United States',
            seendate: '20261223T120000Z'
          }] });
        }
        throw new Error('unexpected-test-host:' + parsed.hostname);
      }
    });
    const gdelt = result.sourceSearches.find(item => item.sourceId === 'gdelt-doc-search');
    assert.ok(gdelt, 'GDELT must be included in the runtime fallback chain');
    assert.equal(gdelt.sourceType, 'public-web-news-discovery');
    assert.ok(gdelt.queriesAttempted > 0 && gdelt.queriesAttempted <= 1, 'GDELT must stay within its two-query budget');
    assert.ok(requests.includes('api.gdeltproject.org'));
    assert.ok(result.candidates.some(candidate =>
      candidate.discovery?.source === 'gdelt-doc-search' &&
      candidate.discovery?.sourceType === 'public-web-news-discovery' &&
      candidate.discovery?.leadOnly === true &&
      candidate.discovery?.effectsImported === false
    ), 'a relevant news result may add an attributable discovery lead, never an imported effect');
  } finally {
    if (previousCoreKey === undefined) delete process.env.CORE_API_KEY; else process.env.CORE_API_KEY = previousCoreKey;
    if (previousCoreApproval === undefined) delete process.env.CORE_COMMERCIAL_USE_APPROVED; else process.env.CORE_COMMERCIAL_USE_APPROVED = previousCoreApproval;
    if (previousOpenAireId === undefined) delete process.env.OPENAIRE_CLIENT_ID; else process.env.OPENAIRE_CLIENT_ID = previousOpenAireId;
    if (previousOpenAireSecret === undefined) delete process.env.OPENAIRE_CLIENT_SECRET; else process.env.OPENAIRE_CLIENT_SECRET = previousOpenAireSecret;
    if (previousOpenAireToken === undefined) delete process.env.OPENAIRE_API_TOKEN; else process.env.OPENAIRE_API_TOKEN = previousOpenAireToken;
  }
});


test('air-pollution relevance rejects marine and water-treatment false positives', () => {
  const { inferInterventionFamily } = require('../js/source-driven-intervention-discovery');
  assert.equal(interventionMatchesProblem('reduce air pollution', {
    name: 'Prevent pollution and reduce harmful emissions at sea',
    discoveryText: 'The report also mentions clean air zone policy'
  }, 'municipal'), false);
  assert.equal(interventionMatchesProblem('reduce air pollution', {
    name: 'water treatment',
    discoveryText: 'The abstract references low emission zones'
  }, 'municipal'), false);
  assert.equal(interventionMatchesProblem('reduce air pollution', {
    name: 'low emission zone',
    discoveryText: ''
  }, 'municipal'), true);
  assert.equal(interventionMatchesProblem('reduce air pollution', {
    name: 'industrial emissions control',
    discoveryText: ''
  }, 'municipal'), true);
  assert.ok(inferInterventionFamily('low emission zone').includes('environmental'));
  const queryPlan = buildDiscoveryQueryPlan('reduce air pollution', 'municipal');
  assert.ok(queryPlan.some(item => /low emission zone|clean air zone|industrial emissions control/i.test(item.query)),
    'environmental family expansion must search for air-specific emissions mechanisms');
  assert.ok(taxonomyTerms('reduce air pollution', 'municipal').includes('clean air zone'));
  assert.equal(isActionableInterventionTitle('Drive in a clean air zone'), false,
    'informational driving guidance is not an intervention');
  assert.equal(isActionableInterventionTitle('Clean Air Zones'), true);
  assert.equal(isActionableInterventionTitle('Clean Air Zone Boundary'), false,
    'geospatial boundary layers are data artifacts, not interventions');
});


test('employee training completion relevance excludes generic job-placement options', () => {
  assert.equal(interventionMatchesProblem('increase employee training completion', {
    name: 'job placement',
    discoveryText: 'The abstract also mentions learning management systems and training completion incentives'
  }, 'business'), false);
  assert.equal(interventionMatchesProblem('increase employee training completion', {
    name: 'learning management system',
    discoveryText: ''
  }, 'business'), true);
  assert.equal(interventionMatchesProblem('increase employee training completion', {
    name: 'mandatory training program',
    discoveryText: ''
  }, 'business'), true);
  assert.ok(taxonomyTerms('increase employee training completion', 'business').includes('learning management system'));
});


test('research recall expands opioid overdose and energy poverty without synthesizing candidates', () => {
  const opioid = discoveryRecallTerms('study interventions for opioid overdose prevention', 'research');
  for (const term of ['naloxone distribution','supervised consumption services','drug checking service','medications for opioid use disorder']) {
    assert.ok(opioid.includes(term), `missing opioid intervention retrieval term: ${term}`);
  }
  const energy = discoveryRecallTerms('study energy poverty interventions', 'research');
  for (const term of ['low-income energy assistance','utility debt relief','home energy retrofit','direct energy assistance']) {
    assert.ok(energy.includes(term), `missing energy-poverty retrieval term: ${term}`);
  }
});

test('overdose and remote-service candidates receive meaningful cross-domain families', () => {
  const overdoseFamilies = inferInterventionFamily('naloxone distribution and supervised consumption services');
  assert.ok(overdoseFamilies.includes('health-service'));
  assert.ok(overdoseFamilies.includes('public-safety'));
  const takeHomeNaloxoneFamilies = inferInterventionFamily('take-home naloxone program');
  assert.ok(takeHomeNaloxoneFamilies.includes('health-service'));
  assert.ok(takeHomeNaloxoneFamilies.includes('public-safety'));
  const energyFamilies = inferInterventionFamily('utility arrears assistance and home energy retrofit');
  assert.ok(energyFamilies.includes('energy'));
  assert.ok(energyFamilies.includes('economic-support'));
  const remoteFamilies = inferInterventionFamily('remote service enablement and customer self-service');
  assert.ok(remoteFamilies.includes('digital-access'));
  assert.ok(remoteFamilies.includes('public-service'));
});


test('enterprise remote-service delivery infers service and digital-access domains before retrieval', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const problem = 'improve remote service delivery';
  const domains = mod.inferWorkspaceDomains(problem, 'enterprise');
  assert.ok(domains.includes('publicService'), 'remote service delivery must map to enterprise public-service domain');
  assert.ok(domains.includes('digitalAccess'), 'remote service delivery must map to enterprise digital-access domain');
  assert.deepEqual(mod.expectedInterventionFamilies(problem, 'enterprise').sort(), ['digital-access', 'public-service']);
  const terms = mod.taxonomyTerms(problem, 'enterprise');
  for (const term of ['remote service enablement', 'customer self-service', 'accessible digital channel']) {
    assert.ok(terms.includes(term), 'enterprise taxonomy must retain ' + term);
  }
});
