'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runNextWaveDiscoveryTournament, createDiagnosticFetch, doiSeedsFromCandidates } = require('./next-wave-runner');

const source = { sourceId: 'fixture-catalogue', queryLimit: 2 };
const jsonResponse = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
const fetchImpl = async () => jsonResponse({ message: { reference: [] } });

test('executes non-citation next-wave streams through the discovery adapter and labels every outcome', async () => {
  const calls = [];
  const result = await runNextWaveDiscoveryTournament({
    problem: 'reduce violent crime', geography: 'Ottawa, Canada',
    mechanisms: ['focused deterrence'],
    controlledTerms: ['community violence'],
    jurisdictionTerms: { default: ['serious violence reduction'] },
    citedWorkIds: ['10.1234/seed'], sources: [source], fetchImpl,
    discoverImpl: async input => {
      calls.push(input);
      const query = input.queryPlanOverride[0].query;
      const candidates = query.includes('evaluation') ? [] : [{
        id: 'lead-' + calls.length, name: 'Community violence interruption',
        canonicalName: 'Community violence interruption',
        interventionFamily: ['violence-prevention'],
        discovery: { source: 'fixture-catalogue', externalId: 'https://example.org/record' }
      }];
      return {
        candidates,
        sourceSearches: [{ sourceId: 'fixture-catalogue', queriesAttempted: input.queryPlanOverride.length,
          failedQueryCount: 0, status: 'complete', attempts: input.queryPlanOverride.map(item => ({
            query: item.query, status: 'success', candidatesReturned: candidates.length
          })) }]
      };
    }
  });
  assert.equal(calls.length, 5, 'baseline plus four non-citation streams execute; citation-chain is not sent as a fake catalogue query');
  assert.equal(result.arms.find(x => x.id === 'citation-chain').status, 'executed-empty');
  assert.ok(result.arms.every(arm => Array.isArray(arm.candidates)), 'every arm must expose a candidate array for union/deduplication');
  assert.equal(result.arms.find(x => x.id === 'controlled-vocabulary').status, 'completed-with-candidates');
  assert.equal(result.arms.find(x => x.id === 'evaluation-first').status, 'executed-empty');
  assert.equal(result.arms[0].id, 'baseline');
  assert.equal(result.combinedUniqueCandidates, 1);
  assert.equal(result.duplicateAppearances, 3);
  assert.equal(result.combinedIncrementalUniqueCandidates, 0, 'the matched baseline candidate must not be counted as incremental');
  assert.ok(calls.every(call => call.disableAutomaticExpansions && call.exhaustQueryPlan));
});

test('follows real DOI seeds to deposited references without fabricating forward citation lists', async () => {
  const result = await runNextWaveDiscoveryTournament({
    problem: 'reduce violent crime', geography: 'Ottawa, Canada',
    citedWorkIds: ['10.1234/seed'], sources: [source],
    fetchImpl: async url => jsonResponse({ message: {
      DOI: '10.1234/seed', reference: [
        { DOI: '10.5678/ref-a', 'article-title': 'Focused deterrence evaluation' },
        { unstructured: 'Author (2020). Community violence prevention.' }
      ]
    } }),
    discoverImpl: async () => ({ candidates: [], sourceSearches: [] })
  });
  const citation = result.arms.find(x => x.id === 'citation-chain');
  assert.equal(citation.status, 'completed-with-references');
  assert.equal(citation.referenceCount, 2);
  assert.equal(citation.references[0].seedDoi, '10.1234/seed');
  assert.equal(citation.forwardCitationStatus, 'not-available-through-public-crossref-api');
  assert.deepEqual(citation.candidates, [], 'citation references must not be misrepresented as intervention candidates');
});

test('derives bounded citation seeds from DOI-bearing baseline candidates when explicit seeds are absent', async () => {
  const calls = [];
  const result = await runNextWaveDiscoveryTournament({
    problem: 'reduce violent crime', geography: 'Ottawa, Canada',
    sources: [source], fetchImpl: async () => jsonResponse({ message: {
      DOI: '10.5678/seed', reference: [{ DOI: '10.5678/ref', 'article-title': 'Violence prevention evaluation' }]
    } }),
    discoverImpl: async input => {
      calls.push(input);
      const isBaseline = calls.length === 1;
      return { candidates: isBaseline ? [{
        id: 'paper-seed', name: 'Violence prevention evaluation',
        discovery: { source: 'crossref', externalId: 'https://doi.org/10.1234/seed-paper' }
      }] : [], sourceSearches: [] };
    }
  });
  const citation = result.arms.find(arm => arm.id === 'citation-chain');
  assert.equal(citation.status, 'completed-with-references');
  assert.equal(citation.seedCount, 1);
  assert.equal(citation.plannedQueries[0], 'crossref-work-record:10.1234/seed-paper');
  assert.deepEqual(doiSeedsFromCandidates([
    { discovery: { externalId: 'https://doi.org/10.1234/a' } },
    { discovery: { url: 'https://doi.org/10.5678/b' } },
    { discovery: { externalId: 'https://doi.org/10.1234/a' } }
  ]), ['10.1234/a', '10.5678/b']);
});

test('distinguishes absent vocabulary and absent citation seeds from executed-empty searches', async () => {
  const result = await runNextWaveDiscoveryTournament({
    problem: 'reduce a novel issue', geography: 'Ottawa, Canada',
    sources: [source], fetchImpl, enableAutomaticCitationSeedSearch: false,
    discoverImpl: async () => ({ candidates: [], sourceSearches: [] })
  });
  assert.equal(result.arms.find(x => x.id === 'controlled-vocabulary').status, 'no-plan-inputs');
  assert.equal(result.arms.find(x => x.id === 'citation-chain').status, 'no-seed-works');
  assert.deepEqual(result.arms.find(x => x.id === 'citation-chain').candidates, []);
  assert.equal(result.arms.find(x => x.id === 'causal-mechanism').status, 'no-plan-inputs');
});

test('rejects missing source adapter inputs', async () => {
  await assert.rejects(() => runNextWaveDiscoveryTournament({ problem: 'crime', geography: 'Ottawa' }),
    /sources-and-fetch-required/);
});


test('preserves record, extraction, relevance and provider failure diagnostics per source query', async () => {
  const result = await runNextWaveDiscoveryTournament({
    problem: 'reduce road salt runoff', geography: 'Ottawa, Canada',
    controlledTerms: ['road deicing'], sources: [source], fetchImpl,
    discoverImpl: async input => ({
      candidates: [],
      sourceSearches: [{
        sourceId: 'fixture-catalogue', queriesAttempted: 1, failedQueryCount: 0,
        status: 'searched-empty', failureClasses: {},
        attempts: [{
          query: input.queryPlanOverride[0].query, queryLayer: 'fixture',
          status: 'searched-empty', recordsConsidered: 12, licenseRejectedRecords: 1,
          extractedCandidates: 3, rejectedByRelevance: 3,
          rejectedCandidateSamples: [{ name: 'Unrelated catalogue item' }],
          extractionDiagnostics: { recordsSeen: 12, recordsWithCandidates: 3 },
          candidatesReturned: 0, pagesFetched: 1, paginationComplete: true
        }]
      }]
    })
  });
  const attempt = result.arms.find(arm => arm.id === 'baseline').sourceDiagnostics[0].attempts[0];
  assert.equal(attempt.recordsConsidered, 12);
  assert.equal(attempt.licenseRejectedRecords, 1);
  assert.equal(attempt.extractedCandidates, 3);
  assert.equal(attempt.rejectedByRelevance, 3);
  assert.equal(attempt.rejectedCandidateSamples[0].name, 'Unrelated catalogue item');
  assert.equal(attempt.extractionDiagnostics.recordsSeen, 12);
});

test('captures bounded HTTP error response diagnostics without logging query values', async () => {
  const responseFetch = async url => new Response('upstream conflict: request rejected', {
    status: 409,
    headers: { 'content-type': 'text/plain', 'x-request-id': 'req-test-409' }
  });
  const result = await runNextWaveDiscoveryTournament({
    problem: 'reduce road salt runoff', geography: 'Ottawa, Canada',
    sources: [source], fetchImpl: responseFetch,
    discoverImpl: async input => {
      await input.fetchImpl('https://catalogue.example/api/search?q=private+query');
      return { candidates: [], sourceSearches: [{
        sourceId: 'fixture-catalogue', queriesAttempted: 1, failedQueryCount: 1,
        status: 'search-failed', failureClasses: { 'upstream-4xx': 1 },
        attempts: [{ query: input.queryPlanOverride[0].query, status: 'search-failed',
          failureClass: 'upstream-4xx', failureStatus: 409, failureReason: 'upstream-http:409' }]
      }] };
    }
  });
  const diagnostic = result.arms.find(arm => arm.id === 'baseline').transportDiagnostics[0];
  assert.equal(diagnostic.status, 409);
  assert.equal(diagnostic.contentType, 'text/plain');
  assert.equal(diagnostic.requestId, 'req-test-409');
  assert.equal(diagnostic.bodyCategory, 'conflict');
  assert.equal(Object.hasOwn(diagnostic, 'bodySnippet'), false);
  assert.deepEqual(diagnostic.queryKeys, ['q']);
  assert.equal(JSON.stringify(diagnostic).includes('private query'), false);
  assert.equal(JSON.stringify(diagnostic).includes('token=secret'), false);
  assert.ok(diagnostic.elapsedMs >= 0);
});


test('captures network-level transport exceptions without leaking arbitrary error messages', async () => {
  const diagnostics = [];
  const diagnosticFetch = createDiagnosticFetch(async () => {
    const error = new Error('request failed for https://private.example/?token=secret');
    error.code = 'ECONNRESET';
    throw error;
  }, diagnostics);
  await assert.rejects(() => diagnosticFetch('https://catalogue.example/api/search?q=private+query'), /request failed/);
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].status, null);
  assert.deepEqual(diagnostics[0].queryKeys, ['q']);
  assert.equal(diagnostics[0].transportError.name, 'Error');
  assert.equal(diagnostics[0].transportError.code, 'ECONNRESET');
  assert.equal(JSON.stringify(diagnostics).includes('private query'), false);
  assert.equal(JSON.stringify(diagnostics).includes('token=secret'), false);
});


test('omits non-allowlisted transport error codes from diagnostics', async () => {
  const diagnostics = [];
  const diagnosticFetch = createDiagnosticFetch(async () => {
    const error = new Error('opaque');
    error.code = 'token=do-not-log';
    throw error;
  }, diagnostics);
  await assert.rejects(() => diagnosticFetch('https://catalogue.example/api/search'));
  assert.equal(diagnostics[0].transportError.code, null);
  assert.equal(JSON.stringify(diagnostics).includes('do-not-log'), false);
});

test('classifies provider response bodies without retaining their text', () => {
  const { classifyResponseBody } = require('./next-wave-runner');
  assert.equal(classifyResponseBody('upstream conflict: request rejected'), 'conflict');
  assert.equal(classifyResponseBody('429 too many requests'), 'rate-limit');
  assert.equal(classifyResponseBody('502 Bad Gateway'), 'upstream-gateway');
  assert.equal(classifyResponseBody(''), null);
});


test('does not label mixed successful and failed provider attempts as an empty successful search', () => {
  const { classifyArmOutcome } = require('./next-wave-runner');
  assert.equal(classifyArmOutcome([
    { status: 'searched-empty' }, { status: 'search-failed' }
  ], []), 'completed-with-provider-failures');
  assert.equal(classifyArmOutcome([
    { status: 'search-failed' }, { status: 'search-failed' }
  ], []), 'provider-failed');
  assert.equal(classifyArmOutcome([
    { status: 'success' }, { status: 'search-failed' }
  ], [{ name: 'A relevant intervention' }]), 'completed-with-provider-failures');
});

test('discovers relevant DOI seeds from Crossref when no explicit or catalogue DOI seeds exist', async () => {
  const calls = [];
  const result = await runNextWaveDiscoveryTournament({
    problem: 'reduce violent crime', geography: 'Ottawa, Canada',
    mechanisms: ['community violence intervention'], sources: [source],
    fetchImpl: async url => {
      calls.push(String(url));
      if (String(url).includes('query.bibliographic')) return jsonResponse({ message: { items: [
        { DOI: '10.1111/relevant', title: ['Community violence intervention and crime reduction'], abstract: 'Evaluation of a community violence intervention.' },
        { DOI: '10.1111/unrelated', title: ['Marine algae taxonomy'], abstract: 'A study of ocean ecology.' }
      ] } });
      return jsonResponse({ message: { DOI: '10.1111/relevant', reference: [
        { DOI: '10.2222/cited', 'article-title': 'Community violence prevention evaluation' }
      ] } });
    },
    discoverImpl: async () => ({ candidates: [], sourceSearches: [] })
  });
  const citation = result.arms.find(arm => arm.id === 'citation-chain');
  assert.equal(citation.status, 'completed-with-references');
  assert.equal(citation.seedSearchStatus, 'completed-with-seeds');
  assert.equal(citation.seedCount, 1);
  assert.equal(citation.seedSearchResultCount, 2);
  assert.equal(citation.seedSearch.seeds[0].doi, '10.1111/relevant');
  assert.equal(citation.referenceCount, 1);
  assert.equal(calls.length, 2, 'one relevance-filtered Crossref search plus one DOI reference lookup');
  assert.ok(calls[0].includes('query.bibliographic'));
});

test('filters Crossref seed candidates using problem and mechanism terminology', () => {
  const { selectRelevantCrossrefSeeds } = require('./next-wave-runner');
  const seeds = selectRelevantCrossrefSeeds([
    { DOI: '10.1111/a', title: ['Community violence intervention reduces crime'] },
    { DOI: '10.1111/b', title: ['Marine ecology and algae taxonomy'] }
  ], 'reduce violent crime', ['community violence intervention']);
  assert.deepEqual(seeds.map(item => item.doi), ['10.1111/a']);
});

