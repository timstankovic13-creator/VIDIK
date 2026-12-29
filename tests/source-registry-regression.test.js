'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { SOURCE_REGISTRY, sourceRegistry, validateRegistry } = require('../js/source-registry');
const { retrieveCkanSearch, classifyDiscoveryFailure } = require('../js/source-driven-intervention-discovery');

test('all governed sources validate', () => {
  const results = validateRegistry();
  assert.equal(results.length, SOURCE_REGISTRY.length);
  assert.ok(results.every(result => result.valid), JSON.stringify(results));
});

test('intervention discovery registry spans multiple official catalogues', () => {
  const sources = sourceRegistry({ domains: ['intervention-universe'] });
  assert.ok(sources.length >= 5);
  assert.ok(sources.some(source => source.sourceId === 'ca-ontario-program-discovery'));
  assert.ok(sources.some(source => source.sourceId === 'uk-open-data-program-discovery'));
  const australianCatalogue = SOURCE_REGISTRY.find(source => source.sourceId === 'au-open-data-program-discovery');
  assert.ok(australianCatalogue, 'retain the Australian catalogue in the governed registry');
  assert.equal(australianCatalogue.enabled, false, 'the repeatedly failing Australian catalogue must remain disabled until revalidated');
  assert.match(australianCatalogue.disabledReason, /HTTP 503/, 'document the live-health evidence behind the disabled state');
  assert.equal(sources.some(source => source.sourceId === 'au-open-data-program-discovery'), false, 'disabled catalogue must not enter active discovery');
});

test('Ontario CKAN discovery uses the documented language-prefixed API route and conservative pacing', () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  assert.ok(source);
  assert.equal(source.url, 'https://data.ontario.ca/en/api/3/action/package_search?q=');
  assert.equal(source.requestIntervalMs, 10000);
});


test('Ontario CKAN retries a transient localized-route failure on the root API route', async () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  const requested = [];
  const fetchImpl = async url => {
    requested.push(String(url));
    if (String(url).includes('/en/api/3/action/')) return {
      ok: false, status: 409,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
      text: async () => JSON.stringify({ error: { message: 'SOLR returned an error running query: private query detail' } })
    };
    return {
      ok: true, status: 200,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
      arrayBuffer: async () => Buffer.from(JSON.stringify({ success: true, result: { results: [] } }))
    };
  };
  const snapshot = await retrieveCkanSearch({
    source, query: 'violent crime program', fetchImpl,
    options: { providerRequestSlot: async () => () => {} }
  });
  assert.equal(requested.length, 2);
  assert.match(requested[0], /\/en\/api\/3\/action\/package_search/);
  assert.match(requested[1], /\/api\/3\/action\/package_search/);
  assert.equal(snapshot.retrieval.endpointFallback.primaryStatus, 409);
});

test('Ontario CKAN gateway failure can still use the root API fallback route', async () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  const requested = [];
  const fetchImpl = async url => {
    requested.push(String(url));
    if (String(url).includes('/en/api/3/action/')) return {
      ok: false, status: 502,
      headers: { get: () => null },
      text: async () => '{"error":"bad gateway"}'
    };
    return {
      ok: true, status: 200,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
      arrayBuffer: async () => Buffer.from(JSON.stringify({ success: true, result: { results: [] } }))
    };
  };
  const snapshot = await retrieveCkanSearch({
    source, query: 'municipal drinking water', fetchImpl,
    options: { providerRequestSlot: async () => () => {} }
  });
  assert.equal(requested.length, 2);
  assert.ok(requested[0].includes('/en/api/3/action/package_search'));
  assert.ok(requested[1].includes('/api/3/action/package_search'));
  assert.equal(snapshot.retrieval.endpointFallback.primaryStatus, 502);
});

test('Ontario CKAN compacts a SOLR-conflicting query once after localized and root routes return 409', async () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  const requested = [];
  const fetchImpl = async url => {
    const parsed = new URL(String(url));
    requested.push({ path: parsed.pathname, query: parsed.searchParams.get('q') });
    if (requested.length < 3) return {
      ok: false, status: 409,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
      text: async () => JSON.stringify({ error: { message: 'SOLR returned an error running query' } })
    };
    return {
      ok: true, status: 200,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
      arrayBuffer: async () => Buffer.from(JSON.stringify({ success: true, result: { results: [{ id: 'water-treatment', title: 'Municipal drinking water treatment' }] } }))
    };
  };
  const snapshot = await retrieveCkanSearch({
    source, query: 'improve municipal drinking water quality', fetchImpl,
    options: { providerRequestSlot: async () => () => {} }
  });
  assert.equal(requested.length, 3);
  assert.match(requested[0].path, /\/en\/api\/3\/action\/package_search/);
  assert.match(requested[1].path, /\/api\/3\/action\/package_search/);
  assert.equal(requested[2].query, 'drinking water quality');
  assert.equal(snapshot.retrieval.endpointFallback.queryStrategy, 'compact-query');
  assert.equal(snapshot.retrieval.endpointAttempts.length, 3);
});

test('Ontario CKAN retries a transient root-route gateway failure once after Retry-After', async () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  const requested = [];
  const delays = [];
  const fetchImpl = async url => {
    const parsed = new URL(String(url));
    requested.push(parsed.pathname);
    if (requested.length < 3) return {
      ok: false, status: 502,
      headers: { get: name => name.toLowerCase() === 'retry-after' ? '5' : null },
      text: async () => 'Bad Gateway'
    };
    return {
      ok: true, status: 200,
      headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
      arrayBuffer: async () => Buffer.from(JSON.stringify({ success: true, result: { results: [{ id: 'transit', title: 'Transit service improvement program' }] } }))
    };
  };
  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    const snapshot = await retrieveCkanSearch({
      source, query: 'transit service reliability', fetchImpl,
      options: {
        providerRequestSlot: async () => () => {},
        sleep: async ms => { delays.push(ms); fakeNow += ms; }
      }
    });
    assert.equal(requested.length, 3);
    assert.deepEqual(delays, [5000]);
    assert.equal(snapshot.retrieval.endpointFallback.queryStrategy, 'gateway-retry');
    assert.equal(snapshot.retrieval.endpointAttempts.at(-1).route, 'root-api-retry');
  } finally {
    Date.now = realNow;
  }
});

test('Ontario CKAN does not retry permanent client errors on an alternate route', async () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  let requests = 0;
  await assert.rejects(retrieveCkanSearch({
    source, query: 'violent crime', fetchImpl: async () => {
      requests += 1;
      return { ok: false, status: 400, headers: { get: () => 'application/json' }, text: async () => '{"error":"bad request"}' };
    }, options: { providerRequestSlot: async () => () => {} }
  }), /upstream-http:400/);
  assert.equal(requests, 1);
});

test('provider cooldown suppression is distinct from a new HTTP rate-limit response', () => {
  const error = new Error('provider-cooldown-active');
  error.status = 429;
  error.retryAfterMs = 60000;
  const classified = classifyDiscoveryFailure(error);
  assert.equal(classified.class, 'provider-cooldown');
  assert.equal(classified.stage, 'provider-cooldown');
  assert.equal(classified.terminal, true);
});
