'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProviderRequestSlot } = require('../js/data-acquisition');
const {
  discoverSourceDrivenInterventions,
  taxonomyTerms,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');

const CASES = [
  ['municipal', 'CA', 'reduce extreme heat illness'],
  ['municipal', 'CA', 'reduce wildfire smoke exposure'],
  ['municipal', 'AU', 'reduce bushfire smoke exposure'],
  ['community', 'US', 'reduce heat exposure'],
  ['enterprise', 'US', 'reduce cybersecurity incident risk']
];

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

test('targeted discovery diagnostics for five unresolved 60-case problems', {
  timeout: 12 * 60 * 1000
}, async () => {
  const providerRequestSlot = createProviderRequestSlot({
    overlapInFlightHosts: ['api.crossref.org']
  });
  const fetchImpl = globalThis.fetch;

  const results = await mapWithConcurrency(CASES, 2, async ([workspace, jurisdiction, problem]) => {
    const signal = AbortSignal.timeout(4 * 60 * 1000);
    const discovery = await discoverSourceDrivenInterventions({
      problem, jurisdiction, workspace, rows: 5, fetchImpl, providerRequestSlot, signal
    });
    assert.equal(discovery.problem, problem);
    assert.ok(discovery.sourceSearches.length > 0, 'diagnostic case must have source attempts');

    return {
      workspace,
      jurisdiction,
      problem,
      candidateCount: discovery.candidates?.length || 0,
      candidates: (discovery.candidates || []).map(candidate => ({
        name: candidate.name,
        families: candidate.interventionFamily || [],
        source: candidate.discovery?.source || null,
        classificationBasis: candidate.discovery?.classification?.basis || null,
        discoveryText: String(candidate.discoveryText || '').slice(0, 220)
      })),
      expectedFamilies: expectedInterventionFamilies(problem, workspace),
      expectedClasses: taxonomyTerms(problem, workspace),
      missingFamilies: discovery.interventionUniverse?.missingInterventionFamilies || [],
      missingClasses: discovery.interventionUniverse?.missingInterventionClasses || [],
      sourceSearches: discovery.sourceSearches.map(source => ({
        sourceId: source.sourceId,
        sourceName: source.sourceName,
        queriesAttempted: source.queriesAttempted || 0,
        failedQueryCount: source.failedQueryCount || 0,
        attempts: (source.attempts || []).map(attempt => ({
          query: attempt.query || null,
          queryLayer: attempt.queryLayer || null,
          status: attempt.status || null,
          recordsConsidered: attempt.recordsConsidered || 0,
          extractedCandidates: attempt.extractedCandidates || 0,
          rejectedByRelevance: attempt.rejectedByRelevance || 0,
          candidatesReturned: attempt.candidatesReturned || 0,
          failureClass: attempt.failureClass || null,
          failureStage: attempt.failureStage || null,
          failureStatus: attempt.failureStatus || null,
          providerReason: attempt.providerReason || null,
          retryAfterMs: attempt.retryAfterMs ?? null,
          terminal: attempt.terminal ?? false
        }))
      }))
    };
  });

  console.log('VIDIK TARGETED DISCOVERY DIAGNOSTICS ' + JSON.stringify(results, null, 2));
  assert.equal(results.length, CASES.length);
});
