'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const EvidenceDriven = require('../js/source-driven-evidence-discovery');
const discoverCandidateEvidenceRaw = EvidenceDriven.discoverCandidateEvidence;
EvidenceDriven.discoverCandidateEvidence = options => discoverCandidateEvidenceRaw({
  providerRequestSlot: async () => () => {},
  ...options
});
const SourceDriven = require('../js/source-driven-intervention-discovery');
const Acquisition = require('../js/data-acquisition');

function response(value) { const bytes = Buffer.from(JSON.stringify(value)); return { ok: true, status: 200, headers: { get: name => name === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => bytes }; }

test('evidence discovery searches independent sources per candidate and imports no effects', async () => {
  const candidate = { id: 'candidate:1', name: 'community violence interruption', discoveryText: 'violence prevention', requiredEvidence: ['causal'] };
  const run = await EvidenceDriven.discoverCandidateEvidence({ problem: 'reduce violent crime', candidate, fetchImpl: async url => response(url.includes('openalex') ? { results: [{ id: 'W1', display_name: 'Study of violence interruption' }] } : url.includes('esummary') ? { result: { '12345': { uid: '12345', title: 'Violence interruption evaluation for violent crime' } } } : { esearchresult: { idlist: ['12345'] } }) });
  assert.equal(run.evidenceLeads.length, 2);
  assert.equal(run.evidenceComplete, true);
  assert.equal(run.recommendationEligible, false);
  assert.equal(run.effectsImported, false);
  assert.ok(run.discoveryHash);
});


test('evidence search stops after first provider match and does not count Crossref metadata as independent research', async () => {
  const candidate = {
    id: 'candidate:early-stop',
    name: 'community violence intervention',
    interventionFamily: ['public-safety'],
    discoveryText: 'community violence intervention'
  };
  const sources = [
    EvidenceDriven.canonicalEvidenceSource({ sourceId: 'openalex-works' }),
    EvidenceDriven.canonicalEvidenceSource({ sourceId: 'crossref-works' })
  ];
  const calls = { openalex: 0, crossref: 0 };
  const run = await EvidenceDriven.discoverCandidateEvidence({
    problem: 'reduce violent crime',
    candidate,
    sources,
    fetchImpl: async url => {
      if (url.includes('api.openalex.org')) {
        calls.openalex += 1;
        return response({ results: [{ id: 'W-STOP', display_name: 'Community violence intervention evaluation' }] });
      }
      if (url.includes('api.crossref.org')) {
        calls.crossref += 1;
        return response({ message: { items: [{
          DOI: '10.5555/vidik-early-stop',
          title: ['Community violence intervention evaluation'],
          abstract: 'Evaluation of a community violence intervention program.'
        }] } });
      }
      throw new Error('unexpected-evidence-provider-url');
    }
  });

  assert.deepEqual(calls, { openalex: 1, crossref: 1 },
    'each independent provider should stop querying after its first candidate-matched lead');
  assert.equal(run.sourceSearches.length, 2);
  assert.ok(run.sourceSearches.every(search => search.status === 'evidence-leads-found'));
  assert.equal(run.evidenceSufficiency.independentSourceCount, 1);
  assert.equal(run.evidenceSufficiency.independentSourceFamilyCount, 1);
  assert.equal(run.evidenceComplete, false,
    'OpenAlex plus Crossref metadata alone must not satisfy independent research sufficiency');
});


test('Crossref metadata discovery is capped at one targeted query per candidate', async () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'crossref-works' });
  const requested = [];
  const run = await EvidenceDriven.discoverCandidateEvidence({
    problem: 'reduce extreme heat illness',
    candidate: {
      id: 'candidate:heat-outreach',
      name: 'heat-health outreach program',
      interventionFamily: ['climate-resilience'],
      discoveryText: 'heat-health outreach and cooling centre access'
    },
    sources: [source],
    fetchImpl: async url => {
      requested.push(new URL(url).searchParams.get('query.bibliographic') || new URL(url).searchParams.get('query') || url);
      return response({ message: { items: [] } });
    }
  });
  assert.equal(requested.length, 1, 'Crossref metadata must not fan out or consume the general ten-query provider budget');
  assert.equal(run.sourceSearches.length, 1);
  assert.equal(run.sourceSearches.every(item => item.sourceId === 'crossref-works'), true);
});

test('evidence retrieval retries transient upstream failures with bounded exponential backoff', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  let attempts = 0;
  const delays = [];
  const run = await EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 2,
    retryBaseDelayMs: 20,
    sleep: async ms => delays.push(ms),
    fetchImpl: async () => {
      attempts += 1;
      if (attempts < 3) return { ok: false, status: 503, headers: { get: () => null } };
      return response({ results: [] });
    }
  });
  assert.equal(run.retrieval.status, 200);
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [20, 40], 'transient 5xx retries use bounded exponential backoff');
  assert.equal(run.retrieval.providerRetryCount, 2);
  assert.equal(run.retrieval.providerAttemptDurationsMs.length, 3);
  assert.ok(Number.isFinite(run.retrieval.providerTotalAttemptDurationMs));
});

test('exhausted OpenAlex budget opens a provider cooldown and prevents repeat calls across cases', async () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'openalex-works' });
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return { ok: false, status: 429, headers: { get: () => null },
      text: async () => JSON.stringify({ error: { message: 'Insufficient budget. This request costs $0.001 but you only have $0 remaining.' } }) };
  };
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, { fetchImpl, retryAttempts: 3 }), /upstream-http:429/);
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, { fetchImpl, retryAttempts: 3 }), /provider-cooldown-active/);
  assert.equal(fetchCalls, 1);
});

test('evidence retrieval does not retry an exhausted provider budget even when the response is HTTP 429', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  let attempts = 0;
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 3,
    sleep: async () => assert.fail('an exhausted provider budget must not be retried'),
    fetchImpl: async () => {
      attempts += 1;
      return {
        ok: false,
        status: 429,
        headers: { get: () => null },
        text: async () => JSON.stringify({ error: { message: 'Insufficient budget. This request costs $0.001 but you only have $0 remaining.' } })
      };
    }
  }), error => {
    assert.equal(error.status, 429);
    assert.equal(error.providerReason, 'Insufficient budget. This request costs $0.001 but you only have $0 remaining.');
    return true;
  });
  assert.equal(attempts, 1, 'quota exhaustion should consume one request, not the full retry budget');
});

test('shared provider cooldown permits one bounded recovery wait, then stops', async () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'crossref-works' });
  let fetchCalls = 0;
  const delays = [];
  const fetchImpl = async () => {
    fetchCalls += 1;
    return {
      ok: false,
      status: 429,
      headers: { get: name => name.toLowerCase() === 'retry-after' ? '5' : null },
      text: async () => JSON.stringify({ message: 'rate limited' })
    };
  };
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, {
    fetchImpl,
    retryAttempts: 4,
    sleep: async ms => { delays.push(ms); }
  }), error => {
    assert.equal(error.status, 429);
    assert.equal(error.message, 'provider-cooldown-active');
    assert.equal(error.providerRetryCount, 2);
    assert.deepEqual(error.providerAttemptErrors.map(item => item.reason), [
      'upstream-http:429',
      'provider-cooldown-active',
      'provider-cooldown-active'
    ]);
    return true;
  });
  assert.equal(fetchCalls, 1, 'cooldown recovery must not dispatch repeated requests while the shared cooldown remains active');
  assert.equal(delays.length, 2, 'the provider cooldown gets only one additional recovery wait');
  assert.ok(delays.every(ms => ms >= 4990 && ms <= 5000), 'both cooldown waits stay within the five-second bounded recovery window');
});

test('Crossref skips direct 429 retries but recovers once after the shared cooldown expires', async () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'crossref-works' });
  let fetchCalls = 0;
  const delays = [];
  const fetchImpl = async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) {
      return {
        ok: false,
        status: 429,
        headers: { get: name => name.toLowerCase() === 'retry-after' ? '1' : null },
        text: async () => JSON.stringify({ message: 'rate limited' })
      };
    }
    return response({ message: { items: [] } });
  };
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, {
    fetchImpl, retryAttempts: 2, retryOnRateLimit: false,
    sleep: async () => assert.fail('a direct Crossref 429 must not be retried')
  }), /upstream-http:429/);
  const recovered = await EvidenceDriven.retrieveEvidenceWithRetry(source, {
    fetchImpl, retryAttempts: 2, retryOnRateLimit: false,
    sleep: async ms => {
      delays.push(ms);
      await new Promise(resolve => setTimeout(resolve, ms + 25));
    }
  });
  assert.equal(recovered.retrieval.status, 200);
  assert.equal(fetchCalls, 2, 'one shared-cooldown recovery must dispatch only after the cooldown expires');
  assert.equal(delays.length, 1);
  assert.ok(delays[0] >= 900 && delays[0] <= 1000);
});

test('OpenAlex rate limits preserve provider reason and honor Retry-After', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  let attempts = 0;
  const delays = [];
  const run = await EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 1,
    retryBaseDelayMs: 25,
    sleep: async ms => {
      delays.push(ms);
      // The retrieval layer enforces Retry-After against the real cooldown clock.
      // Advance wall time here so the retry test models the provider's actual wait.
      await new Promise(resolve => setTimeout(resolve, ms));
    },
    fetchImpl: async () => {
      attempts += 1;
      if (attempts === 1) return {
        ok: false,
        status: 429,
        headers: { get: name => name.toLowerCase() === 'retry-after' ? '2' : null },
        text: async () => JSON.stringify({ error: { message: 'API key daily limit exceeded' } })
      };
      return response({ results: [] });
    }
  });
  assert.equal(run.retrieval.status, 200);
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [2000], 'Retry-After must override the shorter exponential fallback');
});

test('OpenAlex 429 diagnostics retain provider reason and retry delay when retries are exhausted', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 0,
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      headers: { get: name => name.toLowerCase() === 'retry-after' ? '3' : null },
      text: async () => JSON.stringify({ error: { message: 'API key daily limit exceeded' } })
    })
  }), error => {
    assert.equal(error.status, 429);
    assert.equal(error.providerReason, 'API key daily limit exceeded');
    assert.equal(error.retryAfterMs, 3000);
    return true;
  });
});

test('OpenAlex does not retry early when Retry-After exceeds the bounded wait window', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  let attempts = 0;
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 2,
    sleep: async () => assert.fail('must not retry before a long Retry-After expires'),
    fetchImpl: async () => {
      attempts += 1;
      return {
        ok: false,
        status: 429,
        headers: { get: name => name.toLowerCase() === 'retry-after' ? '60' : null },
        text: async () => JSON.stringify({ error: { message: 'daily limit' } })
      };
    }
  }), error => {
    assert.equal(error.status, 429);
    assert.equal(error.retryAfterMs, 60000);
    return true;
  });
  assert.equal(attempts, 1);
});

test('candidate evidence stops querying OpenAlex during an extended provider cooldown', async () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'openalex-works' });
  const run = await EvidenceDriven.discoverCandidateEvidence({
    problem: 'reduce violent crime',
    candidate: { id: 'candidate:cooldown', name: 'community violence interruption', interventionFamily: ['public-safety'] },
    sources: [source],
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      headers: { get: name => name.toLowerCase() === 'retry-after' ? '60' : null },
      text: async () => JSON.stringify({ error: { message: 'daily limit' } })
    }),
    sleep: async () => assert.fail('extended provider cooldown must not be retried early')
  });
  assert.equal(run.sourceSearches.length, 1);
  assert.equal(run.sourceSearches[0].retryAfterMs, 60000);
  assert.equal(run.sourceSearches[0].providerReason, 'daily limit');
});

test('evidence retrieval does not retry permanent client errors', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  let attempts = 0;
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 3,
    sleep: async () => assert.fail('permanent 400 must not sleep/retry'),
    fetchImpl: async () => {
      attempts += 1;
      return { ok: false, status: 400, headers: { get: () => null } };
    }
  }), /upstream-http:400/);
  assert.equal(attempts, 1);
});

test('two independent candidate-matched evidence providers remain sufficient when a third provider is unavailable', () => {
  const leads = [
    { id: 'oa-1', sourceId: 'openalex-works', sourceFamily: 'open-literature-index', relevanceStatus: 'candidate-match' },
    { id: 'core-1', sourceId: 'core-works', sourceFamily: 'core-research-aggregator', relevanceStatus: 'candidate-match' }
  ];
  const result = EvidenceDriven.assessEvidenceSufficiency({ sourceSearches: [
    { sourceId: 'openalex-works', status: 'searched-with-leads' },
    { sourceId: 'core-works', status: 'searched-with-leads' },
    { sourceId: 'pubmed-eutils', status: 'search-failed' }
  ], evidenceLeads: leads });
  assert.equal(result.evidenceComplete, true);
  assert.equal(result.failedSourceCount, 1, 'provider outage must remain visible in diagnostics');
  assert.equal(result.independentSourceCount, 2);
  assert.equal(result.independentSourceFamilyCount, 2);
  assert.equal(result.causalSourceCount, 2);
});

test('arbitrary unmatched problems use broad intervention catalogue fallback and audit it', () => {
  const audit = SourceDriven.buildApplicabilityAudit({ problem: 'reduce asteroid impact risk', jurisdiction: 'CA' });
  assert.equal(audit.fallbackUsed, true);
  assert.equal(audit.decision, 'broad-fallback');
  assert.ok(audit.consideredCount > 0);
  assert.ok(SourceDriven.selectInterventionSources({ problem: 'reduce asteroid impact risk', jurisdiction: 'CA' }).length > 0);
});


test('OpenAlex API key is sent as an authorization header, never as a logged URL parameter', async () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'causal-evidence', tier: 'independent_causal_research', url: 'https://api.openalex.org/works' };
  const previous = process.env.OPENALEX_API_KEY;
  process.env.OPENALEX_API_KEY = 'vidik-test-key';
  let observed;
  try {
    await EvidenceDriven.retrieveEvidenceWithRetry(source, { retryAttempts: 0, fetchImpl: async (url, init) => { observed = { url, headers: init.headers }; return response({ results: [] }); } });
  } finally {
    if (previous === undefined) delete process.env.OPENALEX_API_KEY; else process.env.OPENALEX_API_KEY = previous;
  }
  assert.equal(observed.headers.authorization, 'Bearer vidik-test-key');
  assert.equal(observed.url.includes('vidik-test-key'), false);
});

test('Crossref evidence queries support the documented polite-pool mailto parameter', () => {
  const source = { sourceId: 'crossref-works', url: 'https://api.crossref.org/v1/works' };
  const previous = process.env.CROSSREF_MAILTO;
  process.env.CROSSREF_MAILTO = 'vidik-tests@example.org';
  try {
    const url = new URL(EvidenceDriven.buildEvidenceSearchUrl(source, 'flood mitigation program evaluation'));
    assert.equal(url.searchParams.get('mailto'), 'vidik-tests@example.org');
  } finally {
    if (previous === undefined) delete process.env.CROSSREF_MAILTO; else process.env.CROSSREF_MAILTO = previous;
  }
});


test('Crossref public and polite pools enforce documented concurrency and pacing', async () => {
  const source = { sourceId: 'crossref-works', provider: 'Crossref', jurisdiction: 'international', domain: 'causal-evidence', tier: 'independent_causal_research', url: 'https://api.crossref.org/v1/works' };
  const previous = process.env.CROSSREF_MAILTO;
  const runPool = async url => {
    const starts = [];
    let active = 0;
    let maxActive = 0;
    await Promise.all([1, 2, 3].map(() => Acquisition.retrieve({ ...source, url }, {
      fetchImpl: async () => {
        starts.push(Date.now());
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise(resolve => setTimeout(resolve, 1250));
        active -= 1;
        return response({ message: { items: [] } });
      }
    })));
    return { starts, maxActive };
  };
  try {
    delete process.env.CROSSREF_MAILTO;
    const publicPool = await runPool(source.url);
    assert.equal(publicPool.maxActive, 1, 'public Crossref requests must not overlap');
    assert.ok(publicPool.starts[1] - publicPool.starts[0] >= 1000, 'public requests must preserve the one-per-second start limit');
    assert.ok(publicPool.starts[2] - publicPool.starts[1] >= 1000, 'public requests must preserve the one-per-second start limit');

    process.env.CROSSREF_MAILTO = 'vidik-tests@example.org';
    const politeUrl = new URL(source.url);
    politeUrl.searchParams.set('mailto', process.env.CROSSREF_MAILTO);
    const politePool = await runPool(politeUrl.toString());
    assert.equal(politePool.maxActive, 1, 'the polite pool must serialize response bodies to avoid shared 429 cooldown cascades');
    assert.ok(politePool.starts[1] - politePool.starts[0] >= 300, 'polite requests must retain at least the documented three-per-second start interval');
    assert.ok(politePool.starts[2] - politePool.starts[1] >= 300, 'polite requests must retain at least the documented three-per-second start interval');
  } finally {
    if (previous === undefined) delete process.env.CROSSREF_MAILTO; else process.env.CROSSREF_MAILTO = previous;
  }
});

test('OpenAlex supports keyless public retrieval and uses an optional configured API key', async () => {
  const source = { sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international', domain: 'causal-evidence', tier: 'independent_causal_research', url: 'https://api.openalex.org/works' };
  const previous = process.env.OPENALEX_API_KEY;
  const observed = [];
  const fetchImpl = async (_url, options) => {
    observed.push(options.headers);
    return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => Buffer.from('{"results":[]}') };
  };
  try {
    delete process.env.OPENALEX_API_KEY;
    await Acquisition.retrieve(source, { fetchImpl });
    assert.equal(observed[0].authorization, undefined, 'keyless public requests must not invent or send credentials');
    process.env.OPENALEX_API_KEY = 'test-openalex-key';
    await Acquisition.retrieve(source, { fetchImpl });
    assert.equal(observed[1].authorization, 'Bearer test-openalex-key', 'a configured key should be used without becoming mandatory');
  } finally {
    if (previous === undefined) delete process.env.OPENALEX_API_KEY; else process.env.OPENALEX_API_KEY = previous;
  }
});


test('evidence retry stops immediately when its abort signal is already cancelled', async () => {
  const controller = new AbortController();
  controller.abort(new Error('case-timeout'));
  let fetchCalls = 0;
  await assert.rejects(
    EvidenceDriven.retrieveEvidenceWithRetry({
      sourceId: 'openalex-works',
      url: 'https://api.openalex.org/works',
      provider: 'OpenAlex',
      jurisdiction: 'international',
      domain: 'causal-evidence',
      tier: 'independent_causal_research'
    }, {
      signal: controller.signal,
      fetchImpl: async () => { fetchCalls += 1; return response({ results: [] }); }
    }),
    /case-timeout/
  );
  assert.equal(fetchCalls, 0, 'an aborted evidence case must not issue another provider request');
});


test('Europe PMC and OpenAIRE use documented free public search endpoints', () => {
  const europe = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'europe-pmc' });
  const europeUrl = new URL(EvidenceDriven.buildEvidenceSearchUrl(europe, 'community violence intervention'));
  assert.equal(europeUrl.hostname, 'www.ebi.ac.uk');
  assert.equal(europeUrl.searchParams.get('format'), 'json');
  assert.equal(europeUrl.searchParams.get('resultType'), 'core');
  assert.equal(europeUrl.searchParams.get('pageSize'), '20');
  assert.equal(europeUrl.searchParams.get('query'), 'community violence intervention');

  const openaire = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'openaire-graph' });
  const openaireUrl = new URL(EvidenceDriven.buildEvidenceSearchUrl(openaire, 'community violence intervention'));
  assert.equal(openaireUrl.pathname, '/graph/v4/research-products');
  assert.equal(openaireUrl.searchParams.get('search'), 'community violence intervention');
  assert.equal(openaireUrl.searchParams.get('page_size'), '20');
  assert.match(openaireUrl.searchParams.get('select'), /descriptions/);
});

test('OpenAIRE extracts publication metadata but remains an aggregator lead', () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'openaire-graph' });
  const rows = EvidenceDriven.extractEvidenceLeads({
    results: [{
      id: 'openaire:record-1',
      mainTitle: 'Community violence interruption evaluation',
      descriptions: [{ description: 'Evaluation of community violence interruption.' }],
      ids: { doi: '10.5555/openaire.1' }
    }]
  }, source, { id: 'candidate:openaire', name: 'community violence interruption', interventionFamily: ['public-safety'] }, 'reduce violent crime');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceFamily, 'open-literature-index');
  assert.equal(rows[0].sourceType, 'open-literature-aggregator');
  assert.equal(rows[0].evidenceLeadOnly, true);
  assert.equal(rows[0].causalEffectImported, false);
});

test('Europe PMC extracts candidate-matched metadata without importing effects', () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'europe-pmc' });
  const rows = EvidenceDriven.extractEvidenceLeads({
    resultList: { result: [{
      id: 'MED/123',
      source: 'MED',
      pmid: '12345',
      doi: '10.5555/vidik.123',
      title: 'Community violence interruption evaluation',
      abstractText: 'Evaluation of a community violence interruption program.'
    }] }
  }, source, { id: 'candidate:violence', name: 'community violence interruption', interventionFamily: ['public-safety'] }, 'reduce violent crime');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceFamily, 'biomedical-index');
  assert.equal(rows[0].evidenceLeadOnly, true);
  assert.equal(rows[0].causalEffectImported, false);
  assert.equal(rows[0].provenance.contentBasis, 'title-and-abstract');
});

test('default evidence source selection avoids biomedical-only providers for non-health problems', () => {
  const employment = EvidenceDriven.selectDefaultEvidenceSources(
    { interventionFamily: ['employment'] },
    'improve apprentice completion in construction trades'
  ).map(source => source.sourceId);
  assert.ok(employment.includes('openalex-works'));
  assert.ok(employment.includes('crossref-works'));
  assert.ok(!employment.includes('pubmed-eutils'));
  assert.ok(!employment.includes('europe-pmc'));

  const health = EvidenceDriven.selectDefaultEvidenceSources(
    { interventionFamily: ['health-service'] },
    'improve community health access'
  ).map(source => source.sourceId);
  assert.ok(health.includes('pubmed-eutils'));
  assert.ok(health.includes('europe-pmc'));
});

test('default evidence providers remain free-first and keep slow OpenAIRE opt-in', () => {
  assert.ok(EvidenceDriven.DEFAULT_EVIDENCE_SOURCE_IDS.has('europe-pmc'));
  assert.ok(EvidenceDriven.DEFAULT_EVIDENCE_SOURCE_IDS.has('crossref-works'));
  assert.ok(EvidenceDriven.DEFAULT_EVIDENCE_SOURCE_IDS.has('pubmed-eutils'));
  assert.equal(EvidenceDriven.DEFAULT_EVIDENCE_SOURCE_IDS.has('openaire-graph'), true,
    'OpenAIRE is a supported primary provider, but runtime selection requires credentials');
  assert.equal(EvidenceDriven.DEFAULT_EVIDENCE_SOURCE_IDS.has('core-works'), true,
    'CORE is supported as an approved, credential-gated research provider');
});

test('PubMed and Europe PMC records deduplicate by PMID even when Europe PMC also has a DOI', () => {
  const leads = EvidenceDriven.deduplicateEvidenceLeads([
    { id: 'evidence:pubmed-eutils:12345', sourceId: 'pubmed-eutils', relevanceStatus: 'candidate-match', provenance: { externalId: '12345', pmid: '12345' } },
    { id: 'evidence:europe-pmc:10.5555/shared', sourceId: 'europe-pmc', relevanceStatus: 'candidate-match', provenance: { externalId: '10.5555/shared', doi: '10.5555/shared', pmid: '12345' } }
  ]);
  assert.equal(leads.length, 1);
  assert.deepEqual(leads[0].sourceIds.sort(), ['europe-pmc', 'pubmed-eutils']);
});

test('OpenAIRE aggregator overlap is not counted as an independent evidence family', () => {
  const leads = EvidenceDriven.deduplicateEvidenceLeads([
    { id: 'oa:W1', sourceId: 'openalex-works', sourceFamily: 'open-literature-index', relevanceStatus: 'candidate-match', provenance: { externalId: '10.5555/shared-study' } },
    { id: 'openaire:W1', sourceId: 'openaire-graph', sourceFamily: 'open-literature-index', relevanceStatus: 'candidate-match', provenance: { externalId: '10.5555/shared-study' } }
  ]);
  assert.equal(leads.length, 1, 'same DOI across aggregators must collapse to one evidence record');
  assert.deepEqual(leads[0].sourceIds.sort(), ['openaire-graph', 'openalex-works']);
  const result = EvidenceDriven.assessEvidenceSufficiency({
    sourceSearches: [
      { sourceId: 'openalex-works', status: 'evidence-leads-found' },
      { sourceId: 'openaire-graph', status: 'evidence-leads-found' }
    ],
    evidenceLeads: leads
  });
  assert.equal(result.independentSourceCount, 1, 'two aggregators returning the same DOI are one study');
  assert.equal(result.independentSourceFamilyCount, 1, 'aggregator overlap must not inflate independent family coverage');
  assert.equal(result.evidenceComplete, false);
});

test('free providers continue when OpenAlex is rate-limited and merge duplicate DOI provenance', async () => {
  const sources = ['openalex-works', 'europe-pmc', 'crossref-works']
    .map(sourceId => EvidenceDriven.canonicalEvidenceSource({ sourceId }));
  const result = await EvidenceDriven.discoverCandidateEvidence({
    problem: 'reduce violent crime',
    candidate: { id: 'candidate:free-fallback', name: 'community violence interruption', interventionFamily: ['public-safety'] },
    sources,
    maxQueriesPerSource: 1,
    retryAttempts: 0,
    fetchImpl: async url => {
      if (url.includes('api.openalex.org')) return {
        ok: false, status: 429,
        headers: { get: name => name.toLowerCase() === 'retry-after' ? '60' : null },
        text: async () => JSON.stringify({ error: { message: 'free tier daily limit' } })
      };
      if (url.includes('europepmc')) return response({ resultList: { result: [{
        id: 'MED/123', pmid: '12345', doi: '10.5555/shared-study',
        title: 'Community violence interruption evaluation',
        abstractText: 'Community violence interruption evaluation.'
      }] } });
      return response({ message: { items: [{
        DOI: '10.5555/shared-study',
        title: ['Community violence interruption evaluation'],
        abstract: 'Community violence interruption evaluation.'
      }] } });
    }
  });
  assert.equal(result.sourceSearches.find(item => item.sourceId === 'openalex-works').status, 'search-failed');
  assert.ok(result.sourceSearches.some(item => item.sourceId === 'europe-pmc' && item.status === 'evidence-leads-found'));
  assert.ok(result.sourceSearches.some(item => item.sourceId === 'crossref-works' && item.status === 'evidence-leads-found'));
  assert.equal(result.evidenceLeads.length, 1, 'same DOI from two free providers must not double count');
  assert.equal(result.evidenceSufficiency.independentSourceCount, 1,
    'one DOI indexed by Europe PMC and Crossref is one study, not two independent studies');
  assert.equal(result.evidenceSufficiency.independentSourceFamilyCount, 1,
    'Crossref metadata cannot create a second independent research family');
  assert.equal(result.evidenceComplete, false);
  assert.deepEqual(result.evidenceLeads[0].sourceIds.sort(), ['crossref-works', 'europe-pmc']);
  assert.equal(result.recommendationEligible, false);
  assert.equal(result.effectsImported, false);
});


test('CORE evidence adapter builds bounded authenticated-search URLs and extracts abstract-only leads', () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'core-works' });
  assert.ok(source, 'CORE must be in the governed source registry');
  const url = new URL(EvidenceDriven.buildEvidenceSearchUrl(source, 'community violence interruption'));
  assert.equal(url.origin + url.pathname, 'https://api.core.ac.uk/v3/search/works/');
  assert.equal(url.searchParams.get('q'), 'community violence interruption');
  assert.equal(url.searchParams.get('limit'), '20');
  assert.equal(url.searchParams.get('offset'), '0');
  const leads = EvidenceDriven.extractEvidenceLeads({ results: [{
    id: 90210, doi: '10.5555/core-study',
    title: 'Community violence interruption evaluation',
    abstract: 'Evaluation of community violence interruption outcomes.'
  }] }, source, {
    id: 'candidate:core', name: 'community violence interruption',
    interventionFamily: ['public-safety']
  }, 'reduce violent crime');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].sourceFamily, 'core-research-aggregator');
  assert.equal(leads[0].sourceRole, 'causal-research-index');
  assert.equal(leads[0].provenance.contentBasis, 'title-and-abstract');
  assert.equal(leads[0].evidenceLeadOnly, true);
  assert.equal(leads[0].causalEffectImported, false);
});

test('authenticated OpenAIRE and approved CORE are primary; Crossref and OpenAlex are fallbacks', () => {
  const keys = ['OPENAIRE_API_TOKEN','OPENAIRE_CLIENT_ID','OPENAIRE_CLIENT_SECRET','CORE_API_KEY','CORE_COMMERCIAL_USE_APPROVED'];
  const prior = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.OPENAIRE_API_TOKEN = 'test-token';
    delete process.env.OPENAIRE_CLIENT_ID;
    delete process.env.OPENAIRE_CLIENT_SECRET;
    process.env.CORE_API_KEY = 'test-core-key';
    process.env.CORE_COMMERCIAL_USE_APPROVED = 'true';
    const selected = EvidenceDriven.selectDefaultEvidenceSources(
      { interventionFamily: ['employment'] }, 'improve apprentice completion'
    ).map(source => source.sourceId);
    assert.deepEqual(selected, ['openaire-graph','core-works','campbell-evidence','civic-experiment-registry','crossref-works','openalex-works']);
  } finally {
    for (const key of keys) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  }
});

test('OpenAIRE and CORE can satisfy evidence depth only with two distinct study records and independent families', async () => {
  const keys = ['OPENAIRE_API_TOKEN','OPENAIRE_CLIENT_ID','OPENAIRE_CLIENT_SECRET','CORE_API_KEY','CORE_COMMERCIAL_USE_APPROVED'];
  const prior = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.OPENAIRE_API_TOKEN = 'test-openaire-token';
    delete process.env.OPENAIRE_CLIENT_ID;
    delete process.env.OPENAIRE_CLIENT_SECRET;
    process.env.CORE_API_KEY = 'test-core-key';
    process.env.CORE_COMMERCIAL_USE_APPROVED = 'true';
    const sources = ['openaire-graph','core-works','crossref-works','openalex-works']
      .map(sourceId => EvidenceDriven.canonicalEvidenceSource({ sourceId }));
    const calls = [];
    const result = await EvidenceDriven.discoverCandidateEvidence({
      problem: 'reduce violent crime',
      candidate: {
        id: 'candidate:provider-routing',
        name: 'community violence interruption',
        interventionFamily: ['public-safety'],
        discoveryText: 'community violence interruption'
      },
      sources,
      maxQueriesPerSource: 1,
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), authorization: init?.headers?.authorization || null });
        if (String(url).includes('api.openaire.eu')) {
          assert.equal(init.headers.authorization, 'Bearer test-openaire-token');
          return response({ results: [{
            id: 'openaire-1', mainTitle: 'Community violence interruption evaluation',
            descriptions: ['A study evaluating community violence interruption.'],
            pids: [{ scheme: 'doi', value: '10.5555/openaire-study' }]
          }] });
        }
        if (String(url).includes('api.core.ac.uk')) {
          assert.equal(init.headers.authorization, 'Bearer test-core-key');
          return response({ results: [{
            id: 90211, doi: '10.5555/core-study',
            title: 'Community violence interruption implementation trial',
            abstract: 'A trial evaluating community violence interruption implementation.'
          }] });
        }
        throw new Error('fallback-provider-should-not-run-after-sufficiency');
      }
    });
    assert.deepEqual(result.sourceSearches.map(search => search.sourceId), ['openaire-graph','core-works']);
    assert.equal(calls.length, 2, 'once independent evidence sufficiency is met, fallback providers are not called');
    assert.equal(result.evidenceLeads.length, 2);
    assert.equal(result.evidenceSufficiency.independentSourceCount, 2);
    assert.equal(result.evidenceSufficiency.independentSourceFamilyCount, 2);
    assert.equal(result.evidenceSufficiency.causalSourceCount, 1);
    assert.equal(result.evidenceComplete, true);
    assert.equal(result.recommendationEligible, false);
    assert.equal(result.effectsImported, false);
  } finally {
    for (const key of keys) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  }
});

test('same DOI returned by multiple indexes remains one independent study', () => {
  const leads = EvidenceDriven.deduplicateEvidenceLeads([
    { id: 'core:1', sourceId: 'core-works', relevanceStatus: 'candidate-match', provenance: { externalId: '10.5555/one-study', doi: '10.5555/one-study' } },
    { id: 'openalex:1', sourceId: 'openalex-works', relevanceStatus: 'candidate-match', provenance: { externalId: '10.5555/one-study', doi: '10.5555/one-study' } }
  ]);
  const result = EvidenceDriven.assessEvidenceSufficiency({
    sourceSearches: [
      { sourceId: 'core-works', status: 'evidence-leads-found' },
      { sourceId: 'openalex-works', status: 'evidence-leads-found' }
    ],
    evidenceLeads: leads
  });
  assert.equal(leads.length, 1);
  assert.equal(result.independentSourceCount, 1);
  assert.equal(result.independentSourceFamilyCount, 2);
  assert.equal(result.evidenceComplete, false,
    'two provider appearances of one DOI cannot satisfy the two-study requirement');
});


test('identical normalized study titles do not count twice when provider identifiers differ', () => {
  const leads = EvidenceDriven.deduplicateEvidenceLeads([
    {
      id: 'evidence:core:version-a', sourceId: 'core-works',
      title: 'Community violence interruption outcomes: a controlled evaluation',
      relevanceStatus: 'candidate-match',
      provenance: { externalId: '10.5555/version-a', doi: '10.5555/version-a' }
    },
    {
      id: 'evidence:openalex:version-b', sourceId: 'openalex-works',
      title: 'Community violence interruption outcomes: a controlled evaluation',
      relevanceStatus: 'candidate-match',
      provenance: { externalId: '10.5555/version-b', doi: '10.5555/version-b' }
    }
  ]);
  assert.equal(leads.length, 1,
    'identical paper titles must collapse even when repository versions carry different DOIs');
  const sufficiency = EvidenceDriven.assessEvidenceSufficiency({
    sourceSearches: [
      { sourceId: 'core-works', status: 'evidence-leads-found' },
      { sourceId: 'openalex-works', status: 'evidence-leads-found' }
    ],
    evidenceLeads: leads
  });
  assert.equal(sufficiency.independentSourceCount, 1);
  assert.equal(sufficiency.evidenceComplete, false);
});


test('Campbell evidence search uses the public review index and extracts attributed review leads', () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'campbell-evidence' });
  assert.ok(source, 'Campbell must be present in the governed source registry');
  const url = new URL(EvidenceDriven.buildEvidenceSearchUrl(source, 'police stops reduce crime'));
  assert.equal(url.origin + url.pathname, 'https://www.campbellcollaboration.org/');
  assert.equal(url.searchParams.get('s'), 'police stops reduce crime');
  const html = `
    <html><body>
      <article><h2><a href="/review/police-stops-to-reduce-crime/">Police stops to reduce crime: A systematic review and meta-analysis</a></h2>
      <p>This Campbell systematic review synthesizes evidence from studies of police stop interventions and crime outcomes.</p></article>
    </body></html>`;
  const leads = EvidenceDriven.extractEvidenceLeads(
    { format: 'text/html', value: html }, source,
    { id: 'candidate:campbell', name: 'police stops', interventionFamily: ['public-safety'] },
    'reduce crime'
  );
  assert.equal(leads.length, 1);
  assert.equal(leads[0].sourceFamily, 'systematic-review-repository');
  assert.equal(leads[0].sourceRole, 'systematic-review-repository');
  assert.equal(leads[0].evidenceLeadOnly, true);
  assert.equal(leads[0].causalEffectImported, false);
  assert.equal(leads[0].provenance.license, source.license);
});


test('static civic experiment registry is fetched once and reused across candidate evaluations', async () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'civic-experiment-registry' });
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      status: 200,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
      arrayBuffer: async () => Buffer.from(JSON.stringify({ data: [{
        id: 'community-violence-interruption',
        title: 'Community Violence Intervention — City Pilot',
        question: 'Does a community violence interruption program reduce violent crime?',
        intervention: 'Street outreach workers provide conflict mediation and connect high-risk residents with services.',
        summary: 'A city pilot evaluated community violence interruption and measured changes in violent incidents.'
      }] }))
    };
  };
  const options = { problem: 'reduce violent crime', sources: [source], fetchImpl };
  const first = await EvidenceDriven.discoverCandidateEvidence({
    ...options,
    candidate: { id: 'candidate:cache-a', name: 'community violence interruption', interventionFamily: ['public-safety'] }
  });
  const second = await EvidenceDriven.discoverCandidateEvidence({
    ...options,
    candidate: { id: 'candidate:cache-b', name: 'community violence interruption', interventionFamily: ['public-safety'] }
  });
  assert.equal(first.evidenceLeads.length, 1);
  assert.equal(second.evidenceLeads.length, 1);
  assert.equal(fetchCalls, 1, 'the static one-hour-CDN registry must not be downloaded once per candidate');
});

test('civic registry report URLs deduplicate against literature records without creating independent corroboration', () => {
  const merged = EvidenceDriven.deduplicateEvidenceLeads([
    {
      id: 'evidence:civic-experiment-registry:city-pilot',
      sourceId: 'civic-experiment-registry',
      title: 'Community Violence Intervention — City Pilot',
      relevanceStatus: 'candidate-match',
      provenance: { externalId: 'city-pilot', reportUrl: 'https://example.org/reports/cvi?utm_source=registry' }
    },
    {
      id: 'evidence:openalex:work-1',
      sourceId: 'openalex-works',
      title: 'Community Violence Intervention — City Pilot',
      relevanceStatus: 'candidate-match',
      provenance: { externalId: 'work-1', doi: '10.5555/cvi.1', reportUrl: 'https://example.org/reports/cvi' }
    }
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].sourceIds.sort(), ['civic-experiment-registry', 'openalex-works']);
  const sufficiency = EvidenceDriven.assessEvidenceSufficiency({
    sourceSearches: [
      { sourceId: 'civic-experiment-registry', status: 'evidence-leads-found' },
      { sourceId: 'openalex-works', status: 'evidence-leads-found' }
    ],
    evidenceLeads: merged
  });
  assert.equal(sufficiency.independentSourceCount, 1);
  assert.equal(sufficiency.independentSourceFamilyCount, 1);
  assert.equal(sufficiency.evidenceComplete, false);
});

test('Experiment Society civic registry contributes structured, attributed discovery leads without counting as independent corroboration', () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'civic-experiment-registry' });
  assert.ok(source, 'Experiment Society must be present in the governed evidence registry');
  assert.equal(source.license.includes('CC BY 4.0'), true);
  const url = new URL(EvidenceDriven.buildEvidenceSearchUrl(source, 'reduce violent crime'));
  assert.equal(url.toString(), 'https://www.experimentsociety.org/api/registry');
  const payload = {
    apiVersion: '1',
    data: [{
      id: 'community-violence-interruption',
      title: 'Community Violence Intervention — City Pilot',
      institution: 'Example City',
      location: 'United States',
      year: 2024,
      policyArea: 'Public Safety',
      mechanism: 'Targeting',
      question: 'Does a community violence interruption program reduce violent crime?',
      intervention: 'Street outreach workers provide conflict mediation and connect high-risk residents with services.',
      assignmentMethod: 'Randomized controlled trial',
      sampleSize: '1,200 residents',
      primaryOutcome: 'Violent incidents',
      effectEstimate: 'Reported reduction in violent incidents',
      result: 'positive',
      replicationStatus: 'open',
      summary: 'A city pilot evaluated community violence interruption and measured changes in violent incidents.',
      reportUrl: 'https://example.org/report'
    }]
  };
  const leads = EvidenceDriven.extractEvidenceLeads(payload, source,
    { id: 'candidate:cvi', name: 'community violence interruption', interventionFamily: ['public-safety'] },
    'reduce violent crime');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].sourceRole, 'curated-civic-experiment-discovery');
  assert.equal(leads[0].evidenceStatus, 'potential');
  assert.equal(leads[0].causalEffectImported, false);
  assert.equal(leads[0].sourceReportedResult, 'positive');
  assert.equal(leads[0].sourceReportedEffectEstimate, 'Reported reduction in violent incidents');
  assert.equal(leads[0].provenance.contentBasis, 'structured-registry-record');
  assert.equal(leads[0].provenance.attribution, source.attribution);
  const sufficiency = EvidenceDriven.assessEvidenceSufficiency({
    sourceSearches: [{ sourceId: source.sourceId, status: 'evidence-leads-found' }],
    evidenceLeads: leads
  });
  assert.equal(sufficiency.independentSourceCount, 0,
    'curated registry appearances must not inflate independent study or source-family counts');
  assert.equal(sufficiency.evidenceComplete, false);
});


test('civic registry rejects problem-only and cross-domain leads but retains direct intervention matches', () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'civic-experiment-registry' });
  const payload = {
    data: [
      {
        id: 'permit-processing-phoenix',
        title: 'Permit Processing Modernization in Phoenix',
        policyArea: 'Government and Regulation',
        question: 'Does digital permit processing reduce construction approval delays?',
        intervention: 'Online construction permit intake and inspection workflow redesign.'
      },
      {
        id: 'snap-enrollment-simplification',
        title: 'SNAP Enrollment Simplification',
        policyArea: 'Social Protection',
        question: 'Does simplified benefit enrollment improve food assistance uptake?',
        intervention: 'Streamlined application forms and outreach for food benefits.'
      },
      {
        id: 'foreclosure-prevention-simplification',
        title: 'Foreclosure Prevention Simplification',
        policyArea: 'Housing',
        question: 'Does simplified housing assistance prevent foreclosure?',
        intervention: 'Simplified intake and case management for housing support.'
      }
    ]
  };
  const candidate = {
    id: 'candidate:permit-modernization',
    name: 'permit processing modernization',
    interventionFamily: ['regulatory'],
    discoveryText: 'online construction permit intake and inspection workflow redesign'
  };
  const leads = EvidenceDriven.extractEvidenceLeads(payload, source, candidate,
    'reduce construction permitting delays');
  assert.deepEqual(leads.map(lead => lead.provenance.externalId), ['permit-processing-phoenix'],
    'generic problem/family overlap must not admit unrelated registry records');
  assert.equal(leads[0].relevanceStatus, 'candidate-match');
});


test('civic registry candidate matching rejects cross-domain records surfaced by broad discovery text', () => {
  const source = EvidenceDriven.canonicalEvidenceSource({ sourceId: 'civic-experiment-registry' });
  const cases = [
    {
      candidate: { id: 'small-business', name: 'small business grant', interventionFamily: ['economic-support'], discoveryText: 'small business grants and business advisory support' },
      rows: [
        { id: 'village-savings-lending', title: 'Village Savings and Lending', intervention: 'Community savings groups and microfinance for rural households.' },
        { id: 'south-africa-child-support-grant', title: 'South Africa Child Support Grant', intervention: 'Cash transfers for eligible families.' },
        { id: 'finland-basic-income-experiment', title: 'Finland Basic Income Experiment', intervention: 'Unconditional income support for unemployed residents.' }
      ]
    },
    {
      candidate: { id: 'hiring', name: 'structured hiring assessment', interventionFamily: ['employment'], discoveryText: 'structured hiring assessments and evidence-based recruitment' },
      rows: [
        { id: 'seattle-preschool-program', title: 'Seattle Preschool Program', intervention: 'Early childhood education and family support.' },
        { id: 'allington-summer-books-rct', title: 'Allington Summer Books RCT', intervention: 'Summer reading materials for children.' },
        { id: 'nypl-teen-learning-labs', title: 'NYPL Teen Learning Labs', intervention: 'Library learning activities for teenagers.' }
      ]
    },
    {
      candidate: { id: 'disaster', name: 'community emergency preparedness training', interventionFamily: ['infrastructure'], discoveryText: 'community disaster preparedness, emergency training and response coordination' },
      rows: [
        { id: 'la-park-advisory-boards', title: 'Los Angeles Park Advisory Boards', intervention: 'Community participation in local park planning.' },
        { id: 'camden-coalition-hotspotting', title: 'Camden Coalition Hotspotting', intervention: 'Care coordination for high-need patients.' },
        { id: 'lead-seattle', title: 'LEAD Seattle', intervention: 'Diversion and case management for people experiencing homelessness.' }
      ]
    },
    {
      candidate: { id: 'hospital', name: 'hospital queue management', interventionFamily: ['public-service'], discoveryText: 'hospital patient flow, queue management and appointment scheduling' },
      rows: [
        { id: 'camden-hotspotting-hospital', title: 'Camden Coalition Hotspotting', intervention: 'Community-based care coordination for high-need patients.' }
      ]
    }
  ];
  for (const entry of cases) {
    const leads = EvidenceDriven.extractEvidenceLeads({ data: entry.rows }, source, entry.candidate, 'improve public outcomes');
    assert.deepEqual(leads, [], entry.candidate.id + ' must not inherit generic discovery/problem vocabulary');
  }
  const positive = EvidenceDriven.extractEvidenceLeads({ data: [{
    id: 'small-business-grant-direct',
    title: 'Small Business Grant and Advisory Support Evaluation',
    intervention: 'Small business grants paired with business advisory services.'
  }] }, source, cases[0].candidate, 'improve small business survival');
  assert.equal(positive.length, 1, 'direct intervention identity remains discoverable');
});
