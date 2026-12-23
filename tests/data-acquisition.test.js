'use strict';
const assert = require('assert');
const Acquisition = require('../js/data-acquisition');
const { createRecordingFetch, createReplayFetch, withDiscoveryCaptureScope } = require('../js/discovery-capture');

const manifest = Acquisition.requiredDataManifest({ objective: 'improve verified outcome', problem: 'homelessness', horizon: '2027', geography: 'Ottawa' });
assert.strictEqual(manifest.requirements.length, Acquisition.DATA_DOMAINS.length);
assert.ok(manifest.requirements.every(r => r.status === 'unknown'));
assert.strictEqual(manifest.schemaVersion, 'vidik.data-requirement-manifest.v2');

const sources = Acquisition.rankSources([
  { url: 'https://secondary.example/data', provider: 'secondary', jurisdiction: 'CA', domain: 'local-baseline', tier: 'secondary_discovery' },
  { url: 'https://city.example/data.json', provider: 'city', jurisdiction: 'CA-ON', domain: 'local-baseline', tier: 'official_machine_readable' },
  { url: 'https://research.example/study', provider: 'research', jurisdiction: 'CA', domain: 'causal-evidence', tier: 'independent_causal_research' }
]);
assert.strictEqual(sources[0].tierRank, Acquisition.SOURCE_TIERS.official_machine_readable);
assert.strictEqual(sources.find(source => source.provider === 'research').tierRank, Acquisition.SOURCE_TIERS.independent_causal_research);
assert.throws(() => Acquisition.validateSourceDescriptor({ url: 'http://city.example', provider: 'city', jurisdiction: 'CA', domain: 'local-baseline', tier: 'official_machine_readable' }), /https/);
assert.throws(() => Acquisition.validateSourceDescriptor({ url: 'https://127.0.0.1/data', provider: 'city', jurisdiction: 'CA', domain: 'local-baseline', tier: 'official_machine_readable' }), /private-network/);
assert.throws(() => Acquisition.validateSourceDescriptor({ url: 'https://city.example', provider: 'city', jurisdiction: 'CA', domain: 'not-a-domain', tier: 'official_machine_readable' }), /unsupported-data-domain/);
assert.throws(() => Acquisition.validateSourceDescriptor({ url: 'https://u:p@city.example', provider: 'city', jurisdiction: 'CA', domain: 'local-baseline', tier: 'official_machine_readable' }), /credentials/);

const plan = Acquisition.buildAcquisitionPlan({ manifest, candidates: [sources[1], sources[2]] });
assert.strictEqual(plan.steps.find(x => x.domain === 'local-baseline').status, 'SOURCE_FOUND');
assert.strictEqual(plan.steps.find(x => x.domain === 'causal-evidence').status, 'SOURCE_FOUND');
assert.strictEqual(plan.steps.find(x => x.domain === 'cost-resource').status, 'SOURCE_GAP');
assert.ok(plan.sourceDiscovery.missingDomains.includes('cost-resource'));
assert.ok(plan.schemaVersion.endsWith('.v1'));

const fakeFetch = async () => ({ ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => new TextEncoder().encode('{"value":12}').buffer });
(async () => {
  const source = { url: 'https://city.example/data.json', provider: 'city', jurisdiction: 'CA-ON', domain: 'local-baseline', tier: 'official_machine_readable', datasetId: 'x' };
  const { retrieval, bytes } = await Acquisition.retrieve(source, { fetchImpl: fakeFetch, now: new Date('2026-09-12T00:00:00Z') });
  assert.strictEqual(bytes.length, 12);
  assert.strictEqual(retrieval.schemaVersion, 'vidik.source-retrieval.v2');
  assert.strictEqual(retrieval.contentHash.length, 64);
  assert.ok(Number.isFinite(retrieval.providerQueueWaitMs) && retrieval.providerQueueWaitMs >= 0);
  assert.ok(Number.isFinite(retrieval.providerRequestDurationMs) && retrieval.providerRequestDurationMs >= 0);
  let observedQueueRelease = false;
  const timedProfile = await Acquisition.retrieve(source, {
    providerQueueTimeoutMs: 500,
    providerRequestSlot: async () => new Promise(resolve => setTimeout(() => resolve(() => { observedQueueRelease = true; }), 35)),
    fetchImpl: async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
      return fakeFetch();
    }
  });
  assert.ok(timedProfile.retrieval.providerQueueWaitMs >= 25, 'queue-wait telemetry must include provider-slot acquisition delay');
  assert.ok(timedProfile.retrieval.providerRequestDurationMs >= 15, 'request telemetry must include network response duration');
  assert.strictEqual(observedQueueRelease, true, 'timed profiling request must release its provider slot');
  const previousDataGovKey = process.env.DATAGOV_API_KEY;
  process.env.DATAGOV_API_KEY = 'test-datagov-key';
  let dataGovHeaders = null;
  const dataGovSource = { ...source, sourceId: 'us-open-data-program-discovery', url: 'https://api.gsa.gov/technology/datagov/v4/search' };
  await Acquisition.retrieve(dataGovSource, {
    fetchImpl: async (_url, options) => {
      dataGovHeaders = options.headers;
      return fakeFetch();
    }
  });
  assert.strictEqual(dataGovHeaders['X-Api-Key'], 'test-datagov-key');
  if (previousDataGovKey === undefined) delete process.env.DATAGOV_API_KEY;
  else process.env.DATAGOV_API_KEY = previousDataGovKey;
  const missingDataGovKey = process.env.DATAGOV_API_KEY;
  delete process.env.DATAGOV_API_KEY;
  await assert.rejects(
    Acquisition.retrieve(dataGovSource, { fetchImpl: globalThis.fetch }),
    /datagov-api-key-required/
  );
  if (missingDataGovKey !== undefined) process.env.DATAGOV_API_KEY = missingDataGovKey;
  assert.deepStrictEqual(Acquisition.parsePayload(bytes, retrieval.contentType).value, { value: 12 });
  const commaHtml = Buffer.from('<!doctype html><html><body><p>Apprentices, trainees and employers receive support.</p></body></html>');
  assert.strictEqual(Acquisition.parsePayload(commaHtml, 'text/html; charset=utf-8').format, 'text/html',
    'HTML content type must take precedence over comma-based CSV sniffing');
  assert.strictEqual(Acquisition.parsePayload(commaHtml).format, 'text/html',
    'HTML markup must be recognized even when a provider omits its content type');
  assert.strictEqual(Acquisition.parsePayload(Buffer.from('name,description\\nApprentice,Support'), 'text/csv').format, 'text/csv',
    'explicit CSV content types must remain CSV');

  const record = Acquisition.normalizeRecord({ source, retrieval, value: 12, unit: 'people', period: '2026-09', geography: 'Ottawa', aggregation: 'point-in-time', extractionMethod: 'json-field', definition: 'people experiencing homelessness' });
  assert.strictEqual(Acquisition.validateRecord(record).valid, true);
  assert.strictEqual(Acquisition.classifyEvidence({ record, claimType: 'context' }).status, 'supported');
  assert.strictEqual(Acquisition.classifyEvidence({ record, claimType: 'causal' }).status, 'potential');
  assert.strictEqual(Acquisition.validateRecord({ ...record, asOf: '2020-01-01' }, { now: new Date('2026-09-12T00:00:00Z'), maxAgeDays: 365 }).failures.includes('stale-source'), true);
  assert.strictEqual(Acquisition.compareSnapshot(retrieval, retrieval).changed, false);
  const result = Acquisition.buildAcquisitionResult({ manifest, candidates: [source], records: [record], gaps: ['cost-resource'] });
  assert.strictEqual(result.coverage.complete, false);
  assert.ok(result.coverage.missingDomains.includes('cost-resource'));
  assert.ok(result.acquisitionHash);
  let timedOutSignal = null;
  await assert.rejects(Acquisition.retrieve(source, { requestTimeoutMs: 15, fetchImpl: async (_url, options) => { timedOutSignal = options.signal; return new Promise(() => {}); } }), /upstream-request-timeout/);
  assert.strictEqual(timedOutSignal.aborted, true);
  let delayedQueueReleaseCalled = false;
  let queuedFetchCalled = false;
  await Acquisition.retrieve(source, {
    requestTimeoutMs: 10,
    providerQueueTimeoutMs: 100,
    providerRequestSlot: async () => new Promise(resolve => setTimeout(() => resolve(() => { delayedQueueReleaseCalled = true; }), 30)),
    fetchImpl: async () => { queuedFetchCalled = true; return fakeFetch(); }
  });
  assert.strictEqual(queuedFetchCalled, true, 'queue wait must not inherit the much shorter upstream request timeout');
  assert.strictEqual(delayedQueueReleaseCalled, true, 'a successfully acquired provider slot must be released');

  delayedQueueReleaseCalled = false;
  queuedFetchCalled = false;
  await assert.rejects(Acquisition.retrieve(source, {
    requestTimeoutMs: 10,
    providerQueueTimeoutMs: 10,
    providerRequestSlot: async () => new Promise(resolve => setTimeout(() => resolve(() => { delayedQueueReleaseCalled = true; }), 30)),
    fetchImpl: async () => { queuedFetchCalled = true; return fakeFetch(); }
  }), /provider-request-queue-timeout/);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.strictEqual(queuedFetchCalled, false, 'a request must not start after its explicit provider queue deadline');
  assert.strictEqual(delayedQueueReleaseCalled, true, 'a timed-out queued slot must release when its predecessor clears');
  const providerClock = { value: 0 };
  const providerWaits = [];
  const openAlexSlot = Acquisition.createProviderRequestSlot({
    now: () => providerClock.value,
    sleep: async ms => { providerWaits.push(ms); providerClock.value += ms; },
    intervalMs: (_source, url) => new URL(url).hostname === 'api.openalex.org' ? 1000 : 0
  });
  const openAlexSource = { ...source, sourceId: 'openalex-works', url: 'https://api.openalex.org/works' };
  const releaseFirstOpenAlex = await openAlexSlot(openAlexSource, openAlexSource.url);
  releaseFirstOpenAlex();
  const releaseSecondOpenAlex = await openAlexSlot(openAlexSource, openAlexSource.url);
  releaseSecondOpenAlex();
  assert.deepStrictEqual(providerWaits, [1000], 'OpenAlex requests must be paced independently of Crossref');
  assert.strictEqual(providerClock.value, 1000);

  const previousCrossrefMailto = process.env.CROSSREF_MAILTO;
  try {
    delete process.env.CROSSREF_MAILTO;
    const publicCrossrefClock = { value: 0 };
    const publicCrossrefWaits = [];
    const publicCrossrefSlot = Acquisition.createProviderRequestSlot({
      now: () => publicCrossrefClock.value,
      sleep: async ms => { publicCrossrefWaits.push(ms); publicCrossrefClock.value += ms; }
    });
    const crossrefSource = { ...source, sourceId: 'crossref-works', url: 'https://api.crossref.org/works' };
    const publicFirstRelease = await publicCrossrefSlot(crossrefSource, crossrefSource.url);
    let publicSecondStarted = false;
    const publicSecondPromise = publicCrossrefSlot(crossrefSource, crossrefSource.url).then(release => {
      publicSecondStarted = true;
      return release;
    });
    await Promise.resolve();
    assert.strictEqual(publicSecondStarted, false, 'the public Crossref pool must serialize query responses');
    publicFirstRelease();
    const publicSecondRelease = await publicSecondPromise;
    assert.deepStrictEqual(publicCrossrefWaits, [1100], 'public Crossref queries must be paced at no more than one request per second');
    publicSecondRelease();

    process.env.CROSSREF_MAILTO = 'vidik-ci@example.invalid';
    const politeCrossrefClock = { value: 0 };
    const politeCrossrefWaits = [];
    const politeCrossrefSlot = Acquisition.createProviderRequestSlot({
      now: () => politeCrossrefClock.value,
      sleep: async ms => { politeCrossrefWaits.push(ms); politeCrossrefClock.value += ms; }
    });
    const politeFirstRelease = await politeCrossrefSlot(crossrefSource, crossrefSource.url);
    let politeSecondStarted = false;
    let politeThirdStarted = false;
    const politeSecondPromise = politeCrossrefSlot(crossrefSource, crossrefSource.url).then(release => {
      politeSecondStarted = true;
      return release;
    });
    const politeThirdPromise = politeCrossrefSlot(crossrefSource, crossrefSource.url).then(release => {
      politeThirdStarted = true;
      return release;
    });
    await Promise.resolve();
    assert.strictEqual(politeSecondStarted, false, 'the polite Crossref pool must keep one response in flight');
    assert.strictEqual(politeThirdStarted, false, 'queued polite-pool requests must wait for the active response body');
    politeFirstRelease();
    const politeSecondRelease = await politeSecondPromise;
    assert.strictEqual(politeSecondStarted, true);
    assert.strictEqual(politeThirdStarted, false);
    politeSecondRelease();
    const politeThirdRelease = await politeThirdPromise;
    assert.strictEqual(politeThirdStarted, true);
    assert.deepStrictEqual(politeCrossrefWaits, [350, 350], 'polite-pool request starts must retain the documented three-per-second ceiling');
    politeThirdRelease();
  } finally {
    if (previousCrossrefMailto === undefined) delete process.env.CROSSREF_MAILTO;
    else process.env.CROSSREF_MAILTO = previousCrossrefMailto;
  }
  const previousOpenAireOAuthToken = process.env.OPENAIRE_API_TOKEN;
  const previousAnonymousOpenAireClientId = process.env.OPENAIRE_CLIENT_ID;
  const previousAnonymousOpenAireClientSecret = process.env.OPENAIRE_CLIENT_SECRET;
  // Exercise the anonymous public-pool policy independently of real CI credentials.
  delete process.env.OPENAIRE_API_TOKEN;
  delete process.env.OPENAIRE_CLIENT_ID;
  delete process.env.OPENAIRE_CLIENT_SECRET;
  const openAireClock = { value: 0 };
  const openAireWaits = [];
  const openAirePublicSlot = Acquisition.createProviderRequestSlot({
    now: () => openAireClock.value,
    sleep: async ms => { openAireWaits.push(ms); openAireClock.value += ms; }
  });
  const openAireSource = { ...source, sourceId: 'openaire-graph', url: 'https://api.openaire.eu/graph/v4/research-products', requestIntervalMs: 60000 };
  const openAireRelease1 = await openAirePublicSlot(openAireSource, openAireSource.url);
  openAireRelease1();
  const openAireRelease2 = await openAirePublicSlot(openAireSource, openAireSource.url);
  openAireRelease2();
  assert.deepStrictEqual(openAireWaits, [60000], 'unauthenticated OpenAIRE access must remain within 60 requests/hour');
  process.env.OPENAIRE_API_TOKEN = 'test-openaire-service-token';
  const openAireAuthenticatedClock = { value: 0 };
  const openAireAuthenticatedWaits = [];
  const openAireAuthenticatedSlot = Acquisition.createProviderRequestSlot({
    now: () => openAireAuthenticatedClock.value,
    sleep: async ms => { openAireAuthenticatedWaits.push(ms); openAireAuthenticatedClock.value += ms; }
  });
  const openAireRelease3 = await openAireAuthenticatedSlot(openAireSource, openAireSource.url);
  openAireRelease3();
  const openAireRelease4 = await openAireAuthenticatedSlot(openAireSource, openAireSource.url);
  openAireRelease4();
  assert.deepStrictEqual(openAireAuthenticatedWaits, [1000], 'authenticated OpenAIRE service access must stay below 7200 requests/hour');
  if (previousOpenAireOAuthToken === undefined) delete process.env.OPENAIRE_API_TOKEN;
  else process.env.OPENAIRE_API_TOKEN = previousOpenAireOAuthToken;
  if (previousAnonymousOpenAireClientId === undefined) delete process.env.OPENAIRE_CLIENT_ID;
  else process.env.OPENAIRE_CLIENT_ID = previousAnonymousOpenAireClientId;
  if (previousAnonymousOpenAireClientSecret === undefined) delete process.env.OPENAIRE_CLIENT_SECRET;
  else process.env.OPENAIRE_CLIENT_SECRET = previousAnonymousOpenAireClientSecret;
  const cooldownState = new Map();
  let rateLimitedFetchCalls = 0;
  const rateLimitedSource = { ...source, sourceId: 'openalex-works', url: 'https://api.openalex.org/works' };
  const rateLimitedFetch = async () => {
    rateLimitedFetchCalls += 1;
    return { ok: false, status: 429, headers: { get: key => key.toLowerCase() === 'retry-after' ? '120' : null }, text: async () => JSON.stringify({ error: { message: 'daily budget exhausted' } }), arrayBuffer: async () => Buffer.alloc(0) };
  };
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, { fetchImpl: rateLimitedFetch, providerCooldowns: cooldownState }), error => {
    assert.equal(error.status, 429);
    assert.equal(error.retryAfterMs, Acquisition.PROVIDER_QUOTA_COOLDOWN_MS, 'explicit exhausted daily quota must not be retried after a short Retry-After');
    assert.equal(error.providerReason, 'daily budget exhausted');
    return true;
  });
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, { fetchImpl: rateLimitedFetch, providerCooldowns: cooldownState }), error => {
    assert.equal(error.message, 'provider-cooldown-active');
    assert.equal(error.status, 429);
    assert.ok(error.retryAfterMs > 0);
    assert.equal(error.providerReason, 'daily budget exhausted');
    return true;
  });
  assert.equal(rateLimitedFetchCalls, 1, 'a provider Retry-After cooldown must suppress repeated network calls');

  const noHeaderCooldowns = new Map();
  const exhaustedWithoutRetryHeader = async () => ({
    ok: false, status: 429,
    headers: { get: () => null },
    text: async () => JSON.stringify({ error: { message: 'monthly quota exceeded' } }),
    arrayBuffer: async () => Buffer.alloc(0)
  });
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, { fetchImpl: exhaustedWithoutRetryHeader, providerCooldowns: noHeaderCooldowns }), error => {
    assert.equal(error.retryAfterMs, Acquisition.PROVIDER_QUOTA_COOLDOWN_MS);
    return true;
  });
  assert.equal(noHeaderCooldowns.size, 1, 'quota exhaustion without Retry-After must still open a provider cooldown');

  // A transient 429 without quota text or Retry-After must also cool down the
  // shared host; otherwise discovery retries immediately hammer rate-limited APIs.
  const transientRateLimitCooldowns = new Map();
  let transientRateLimitCalls = 0;
  const transientRateLimitFetch = async () => {
    transientRateLimitCalls += 1;
    return {
      ok: false, status: 429,
      headers: { get: () => null },
      text: async () => JSON.stringify({ message: 'too many requests' }),
      arrayBuffer: async () => Buffer.alloc(0)
    };
  };
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, {
    fetchImpl: transientRateLimitFetch,
    providerCooldowns: transientRateLimitCooldowns
  }), error => {
    assert.equal(error.status, 429);
    assert.equal(error.retryAfterMs, Acquisition.PROVIDER_RATE_LIMIT_COOLDOWN_MS);
    return true;
  });
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, {
    fetchImpl: transientRateLimitFetch,
    providerCooldowns: transientRateLimitCooldowns
  }), error => error.message === 'provider-cooldown-active');
  assert.equal(transientRateLimitCalls, 1,
    'headerless transient 429 must suppress immediate repeated provider requests');

  let wrappedFetchCalls = 0;
  const wrappedFetch = async () => {
    wrappedFetchCalls += 1;
    return { ok: false, status: 429, headers: { get: key => key.toLowerCase() === 'retry-after' ? '120' : null }, text: async () => JSON.stringify({ error: { message: 'wrapped client rate limited' } }), arrayBuffer: async () => Buffer.alloc(0) };
  };
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, { fetchImpl: wrappedFetch }), error => error.status === 429);
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, { fetchImpl: wrappedFetch }), error => error.message === 'provider-cooldown-active');
  assert.equal(wrappedFetchCalls, 1, 'wrapped fetch clients must retain Retry-After cooldowns across discovery requests');

  // Concurrent calls can pass the initial cooldown check before the first 429
  // arrives. A queued caller must re-check after it acquires the provider slot.
  let concurrentFetchCalls = 0;
  const concurrentFetch = async () => {
    concurrentFetchCalls += 1;
    return { ok: false, status: 429, headers: { get: key => key.toLowerCase() === 'retry-after' ? '120' : null }, text: async () => JSON.stringify({ error: { message: 'concurrent rate limit' } }), arrayBuffer: async () => Buffer.alloc(0) };
  };
  const concurrentSource = { ...rateLimitedSource, url: 'https://api.crossref.org/concurrent-works' };
  const concurrentSlot = Acquisition.createProviderRequestSlot({ intervalMs: 1 });
  const concurrentResults = await Promise.allSettled([
    Acquisition.retrieve(concurrentSource, { fetchImpl: concurrentFetch, providerRequestSlot: concurrentSlot }),
    Acquisition.retrieve(concurrentSource, { fetchImpl: concurrentFetch, providerRequestSlot: concurrentSlot })
  ]);
  assert.equal(concurrentFetchCalls, 1, 'queued requests must not hit a provider after a preceding 429');
  assert.equal(concurrentResults.filter(result => result.status === 'rejected' && result.reason.message === 'upstream-http:429').length, 1);
  assert.equal(concurrentResults.filter(result => result.status === 'rejected' && result.reason.message === 'provider-cooldown-active').length, 1);

  // Offline replay must reproduce provider cooldown decisions as well as HTTP responses.
  // The live capture records one 429; the following scoped request is suppressed by
  // the shared host cooldown and therefore must be suppressed during replay too.
  let replayNetworkCalls = 0;
  const replayCapture = createRecordingFetch({
    fetchImpl: async () => {
      replayNetworkCalls += 1;
      return {
        ok: false, status: 429, statusText: 'Too Many Requests',
        headers: { get: name => name.toLowerCase() === 'retry-after' ? '120' : name.toLowerCase() === 'content-type' ? 'application/json' : null },
        text: async () => JSON.stringify({ error: 'rate limited' }),
        arrayBuffer: async () => Buffer.from('{"error":"rate limited"}')
      };
    }
  });
  const replaySource = {
    url: 'https://catalogue.example/works?query=shared', provider: 'catalogue',
    jurisdiction: 'international', domain: 'causal-evidence',
    tier: 'independent_causal_research', sourceId: 'crossref-works'
  };
  // Use the default zero-delay host slot: even unpaced providers must serialize
  // cooldown decisions so capture and replay observe the same request boundary.
  const liveCooldownResults = await Promise.allSettled([
    withDiscoveryCaptureScope('problem-a|candidate-a', () => Acquisition.retrieve(replaySource, { fetchImpl: replayCapture.fetchImpl })),
    withDiscoveryCaptureScope('problem-b|candidate-b', () => Acquisition.retrieve(replaySource, { fetchImpl: replayCapture.fetchImpl }))
  ]);
  assert.equal(liveCooldownResults.filter(result => result.status === 'rejected' && result.reason.message === 'upstream-http:429').length, 1);
  assert.equal(liveCooldownResults.filter(result => result.status === 'rejected' && result.reason.message === 'provider-cooldown-active').length, 1);
  assert.equal(replayNetworkCalls, 1, 'live capture must suppress later requests during a provider cooldown');
  const replayFetch = createReplayFetch(replayCapture.exportCapture());
  const replayCooldownResults = await Promise.allSettled([
    withDiscoveryCaptureScope('problem-a|candidate-a', () => Acquisition.retrieve(replaySource, { fetchImpl: replayFetch })),
    withDiscoveryCaptureScope('problem-b|candidate-b', () => Acquisition.retrieve(replaySource, { fetchImpl: replayFetch }))
  ]);
  assert.equal(replayCooldownResults.filter(result => result.status === 'rejected' && result.reason.message === 'upstream-http:429').length, 1);
  assert.equal(replayCooldownResults.filter(result => result.status === 'rejected' && result.reason.message === 'provider-cooldown-active').length, 1);
  assert.deepStrictEqual(replayFetch.replayReport(), { totalRecords: 1, consumedRecords: 1, remainingRecords: 0, complete: true });

  // A captured 429 must not impose its wall-clock Retry-After delay on offline
  // replay. Requests actually sent after the live cooldown have their own
  // recorded responses and must be replayed even when replay runs immediately.
  const delayedCapture = createRecordingFetch({
    fetchImpl: async url => {
      if (String(url).endsWith('/limited')) {
        return {
          ok: false, status: 429, statusText: 'Too Many Requests',
          headers: { get: name => name.toLowerCase() === 'retry-after' ? '0.01' : name.toLowerCase() === 'content-type' ? 'application/json' : null },
          text: async () => JSON.stringify({ error: { message: 'brief provider limit' } }),
          arrayBuffer: async () => Buffer.from('{"error":{"message":"brief provider limit"}}')
        };
      }
      const bytes = Buffer.from('{"results":[{"title":"Recorded success"}]}');
      return {
        ok: true, status: 200, statusText: 'OK',
        headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      };
    }
  });
  const delayedCooldowns = new Map();
  const limitedSource = { ...replaySource, url: 'https://catalogue.example/limited' };
  const recoveredSource = { ...replaySource, url: 'https://catalogue.example/recovered' };
  await assert.rejects(
    Acquisition.retrieve(limitedSource, { fetchImpl: delayedCapture.fetchImpl, providerCooldowns: delayedCooldowns }),
    error => error.message === 'upstream-http:429'
  );
  await new Promise(resolve => setTimeout(resolve, 20));
  const liveRecovered = await Acquisition.retrieve(recoveredSource, { fetchImpl: delayedCapture.fetchImpl, providerCooldowns: delayedCooldowns });
  assert.equal(liveRecovered.retrieval.status, 200);
  const delayedReplay = createReplayFetch(delayedCapture.exportCapture());
  await assert.rejects(
    Acquisition.retrieve(limitedSource, { fetchImpl: delayedReplay }),
    error => error.message === 'upstream-http:429'
  );
  const replayRecovered = await Acquisition.retrieve(recoveredSource, { fetchImpl: delayedReplay });
  assert.equal(replayRecovered.retrieval.status, 200, 'replay must consume the captured success without waiting on wall-clock Retry-After');
  assert.deepStrictEqual(delayedReplay.replayReport(), { totalRecords: 2, consumedRecords: 2, remainingRecords: 0, complete: true });
  let replaySlotCalls = 0;
  const pacingCapture = createRecordingFetch({
    fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => { const bytes = Buffer.from('replay-pacing'); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } })
  });
  await pacingCapture.fetchImpl('https://catalogue.example/replay-pacing');
  const pacingReplay = createReplayFetch(pacingCapture.exportCapture());
  await Acquisition.retrieve({ ...source, url: 'https://catalogue.example/replay-pacing' }, {
    fetchImpl: pacingReplay,
    providerRequestSlot: async () => { replaySlotCalls += 1; throw new Error('live-provider-slot-must-not-run-during-replay'); }
  });
  assert.equal(replaySlotCalls, 0, 'offline replay must bypass live provider pacing and queue waits');

  // A cancelled waiter must be removed from the host queue; the next live
  // request should inherit only the original provider pacing interval.
  const pacingClock = { value: 0 };
  const pacingWaits = [];
  const cancellationSlot = Acquisition.createProviderRequestSlot({
    now: () => pacingClock.value,
    sleep: async ms => { pacingWaits.push(ms); pacingClock.value += ms; },
    intervalMs: 180
  });
  const cancellationSource = { ...source, url: 'https://queue-cancel.example/data' };
  const firstRelease = await cancellationSlot(cancellationSource, cancellationSource.url);
  const queuedController = new AbortController();
  const queuedRequest = cancellationSlot(cancellationSource, cancellationSource.url, queuedController.signal);
  const nextRequest = cancellationSlot(cancellationSource, cancellationSource.url);
  queuedController.abort(new Error('case-timeout'));
  await assert.rejects(queuedRequest, /case-timeout/);
  firstRelease();
  const nextRelease = await nextRequest;
  nextRelease();
  assert.deepStrictEqual(pacingWaits, [180], 'cancelled queue entries must not impose an additional provider pacing interval');
  const retrievalAbortController = new AbortController();
  let providerSlotSignal = null;
  await assert.rejects(Acquisition.retrieve(source, {
    signal: retrievalAbortController.signal,
    providerRequestSlot: async (_source, _url, signal) => {
      providerSlotSignal = signal;
      return () => {};
    },
    fetchImpl: async (_url, options) => {
      retrievalAbortController.abort(new Error('retrieval-case-aborted'));
      return new Promise((resolve, reject) => {
        if (options.signal.aborted) return reject(options.signal.reason);
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
      });
    }
  }), /retrieval-case-aborted/);
  assert.strictEqual(providerSlotSignal, retrievalAbortController.signal, 'retrieval must forward the case signal into provider queue acquisition');

  const previousSemanticScholarKey = process.env.SEMANTIC_SCHOLAR_API_KEY;
  process.env.SEMANTIC_SCHOLAR_API_KEY = 'test-semantic-scholar-key';
  let semanticScholarHeaders;
  await Acquisition.retrieve({
    ...source,
    sourceId: 'semantic-scholar-papers',
    url: 'https://api.semanticscholar.org/graph/v1/paper/search'
  }, {
    fetchImpl: async (_url, options) => {
      semanticScholarHeaders = options.headers;
      return fakeFetch();
    }
  });
  assert.strictEqual(semanticScholarHeaders['x-api-key'], 'test-semantic-scholar-key');
  if (previousSemanticScholarKey === undefined) delete process.env.SEMANTIC_SCHOLAR_API_KEY;
  else process.env.SEMANTIC_SCHOLAR_API_KEY = previousSemanticScholarKey;

  const previousOpenAireAuthToken = process.env.OPENAIRE_API_TOKEN;
  const previousServiceOpenAireClientId = process.env.OPENAIRE_CLIENT_ID;
  const previousServiceOpenAireClientSecret = process.env.OPENAIRE_CLIENT_SECRET;
  // Exercise the static bearer-token path without CI OAuth credentials taking precedence.
  delete process.env.OPENAIRE_CLIENT_ID;
  delete process.env.OPENAIRE_CLIENT_SECRET;
  process.env.OPENAIRE_API_TOKEN = 'test-openaire-service-token';
  let openAireHeaders;
  await Acquisition.retrieve({
    ...source,
    sourceId: 'openaire-graph',
    url: 'https://api.openaire.eu/graph/v4/research-products',
    requestIntervalMs: 60000
  }, {
    fetchImpl: async (_url, options) => {
      openAireHeaders = options.headers;
      return fakeFetch();
    }
  });
  assert.strictEqual(openAireHeaders.authorization, 'Bearer test-openaire-service-token');
  if (previousOpenAireAuthToken === undefined) delete process.env.OPENAIRE_API_TOKEN;
  else process.env.OPENAIRE_API_TOKEN = previousOpenAireAuthToken;
  if (previousServiceOpenAireClientId === undefined) delete process.env.OPENAIRE_CLIENT_ID;
  else process.env.OPENAIRE_CLIENT_ID = previousServiceOpenAireClientId;
  if (previousServiceOpenAireClientSecret === undefined) delete process.env.OPENAIRE_CLIENT_SECRET;
  else process.env.OPENAIRE_CLIENT_SECRET = previousServiceOpenAireClientSecret;

  const previousOpenAireClientId = process.env.OPENAIRE_CLIENT_ID;
  const previousOpenAireClientSecret = process.env.OPENAIRE_CLIENT_SECRET;
  const previousOpenAireOAuthTokenBeforeClientFlow = process.env.OPENAIRE_API_TOKEN;
  process.env.OPENAIRE_CLIENT_ID = 'test-openaire-client';
  process.env.OPENAIRE_CLIENT_SECRET = 'test-openaire-secret';
  delete process.env.OPENAIRE_API_TOKEN;
  let tokenEndpointCalls = 0;
  let oauthResourceHeaders;
  const tokenEndpointUrls = [];
  const openAireOAuthFetch = async (url, options) => {
    const endpoint = String(url);
    if (endpoint.includes('/token')) {
      tokenEndpointCalls += 1;
      tokenEndpointUrls.push(endpoint);
      assert.strictEqual(options.method, 'POST');
      assert.strictEqual(options.body, 'grant_type=client_credentials');
      assert.match(options.headers.authorization, /^Basic /);
      if (endpoint.includes('/oidc/token')) {
        return { ok: false, status: 410, json: async () => ({ error: 'legacy endpoint retired' }) };
      }
      assert.ok(endpoint.includes('/auth/realms/openaire/protocol/openid-connect/token'),
        '410 from legacy AAI must fall back to the Keycloak token endpoint');
      return { ok: true, status: 200, json: async () => ({ access_token: 'renewed-openaire-token', expires_in: 3600 }) };
    }
    oauthResourceHeaders = options.headers;
    return fakeFetch();
  };
  const oauthOpenAireSource = {
    ...source,
    sourceId: 'openaire-graph',
    url: 'https://api.openaire.eu/graph/v4/research-products',
    requestIntervalMs: 0
  };
  await Acquisition.retrieve(oauthOpenAireSource, {
    fetchImpl: openAireOAuthFetch,
    providerRequestSlot: async () => () => {}
  });
  await Acquisition.retrieve(oauthOpenAireSource, {
    fetchImpl: openAireOAuthFetch,
    providerRequestSlot: async () => () => {}
  });
  assert.strictEqual(tokenEndpointCalls, 2, 'OpenAIRE must retry the Keycloak token endpoint only after the legacy endpoint returns 410');
  assert.deepStrictEqual(tokenEndpointUrls, [
    'https://aai.openaire.eu/oidc/token',
    'https://aai.openaire.eu/auth/realms/openaire/protocol/openid-connect/token'
  ]);
  assert.strictEqual(oauthResourceHeaders.authorization, 'Bearer renewed-openaire-token');
  if (previousOpenAireClientId === undefined) delete process.env.OPENAIRE_CLIENT_ID; else process.env.OPENAIRE_CLIENT_ID = previousOpenAireClientId;
  if (previousOpenAireClientSecret === undefined) delete process.env.OPENAIRE_CLIENT_SECRET; else process.env.OPENAIRE_CLIENT_SECRET = previousOpenAireClientSecret;
  if (previousOpenAireOAuthTokenBeforeClientFlow === undefined) delete process.env.OPENAIRE_API_TOKEN; else process.env.OPENAIRE_API_TOKEN = previousOpenAireOAuthTokenBeforeClientFlow;


  const resetNow = 1800000000000;
  assert.strictEqual(Acquisition.parseProviderResetDelay({ get: name => name === 'ratelimit-reset' ? '86400' : null }, resetNow), 86400000, 'RateLimit-Reset is a delta in seconds');
  assert.strictEqual(Acquisition.parseProviderResetDelay({ get: name => name === 'x-ratelimit-reset' ? String((resetNow / 1000) + 172800) : null }, resetNow), 172800000, 'X-RateLimit-Reset is an epoch timestamp');
  assert.strictEqual(Acquisition.parseProviderResetDelay({ get: name => name === 'x-rate-limit-reset' ? new Date(resetNow + 90000000).toUTCString() : null }, resetNow), 90000000, 'date-form reset headers are supported');
  assert.strictEqual(Acquisition.parseProviderResetDelay({ get: () => null }, resetNow), null, 'missing reset headers do not invent a provider reset');
  const resetCooldowns = new Map();
  const resetAwareFetch = async () => ({ ok: false, status: 429,
    headers: { get: name => name.toLowerCase() === 'x-ratelimit-reset' ? String((Date.now() / 1000) + 86400) : (name.toLowerCase() === 'retry-after' ? '120' : null) },
    text: async () => JSON.stringify({ error: { message: 'daily quota exhausted' } }), arrayBuffer: async () => Buffer.alloc(0) });
  await assert.rejects(Acquisition.retrieve(rateLimitedSource, { fetchImpl: resetAwareFetch, providerCooldowns: resetCooldowns }), error => {
    assert.ok(error.retryAfterMs >= 86400000 - 1000, 'quota cooldown must honor the provider reset, not the shorter Retry-After');
    return true;
  });
  const circuitSource = { sourceId: 'test-provider-circuit', provider: 'Test provider', jurisdiction: 'international', domain: 'causal-evidence', tier: 'secondary_discovery', url: 'https://provider-circuit.example.test/api/search' };
  let circuitFetchCalls = 0;
  const circuitFetch = async () => {
    circuitFetchCalls += 1;
    return { ok: false, status: 503, headers: { get: () => null }, text: async () => 'temporarily unavailable' };
  };
  for (let attempt = 0; attempt < 9; attempt += 1) {
    await assert.rejects(Acquisition.retrieve(circuitSource, { fetchImpl: circuitFetch, providerRequestSlot: async () => () => {} }), /upstream-http:503/);
  }
  await assert.rejects(Acquisition.retrieve(circuitSource, { fetchImpl: circuitFetch, providerRequestSlot: async () => () => {} }), error => {
    assert.strictEqual(error.message, 'provider-circuit-open');
    assert.strictEqual(error.status, 503);
    assert.ok(error.retryAfterMs > 0);
    return true;
  });
  assert.strictEqual(circuitFetchCalls, 9, 'an open provider circuit must stop later cases from repeating the request');

  const resetCircuitSource = { ...circuitSource, sourceId: 'test-provider-circuit-reset', url: 'https://provider-circuit-reset.example.test/api/search' };
  let resetCircuitCalls = 0;
  const resetCircuitFetch = async () => {
    resetCircuitCalls += 1;
    if (resetCircuitCalls <= 2) return { ok: false, status: 503, headers: { get: () => null }, text: async () => 'temporarily unavailable' };
    return { ok: true, status: 200, headers: { get: name => name === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => Buffer.from('{}') };
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await assert.rejects(Acquisition.retrieve(resetCircuitSource, { fetchImpl: resetCircuitFetch, providerRequestSlot: async () => () => {} }), /upstream-http:503/);
  }
  await Acquisition.retrieve(resetCircuitSource, { fetchImpl: resetCircuitFetch, providerRequestSlot: async () => () => {} });
  await Acquisition.retrieve(resetCircuitSource, { fetchImpl: resetCircuitFetch, providerRequestSlot: async () => () => {} });
  assert.strictEqual(resetCircuitCalls, 4, 'a successful response resets the consecutive failure circuit');
  console.log('data acquisition tests passed');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });