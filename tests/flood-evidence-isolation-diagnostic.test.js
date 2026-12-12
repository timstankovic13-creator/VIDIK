'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');
const { discoverCandidateUniverseEvidence } = require('../js/source-driven-evidence-discovery');

test('diagnostic: isolate flood intervention discovery from bounded evidence retrieval', { timeout: 8 * 60 * 1000 }, async () => {
  const problem = 'reduce flood damage';
  const started = Date.now();
  const discovery = await discoverSourceDrivenInterventions({
    problem,
    jurisdiction: 'US',
    workspace: 'municipal',
    rows: 5
  });
  const discoveryMs = Date.now() - started;
  const candidates = (discovery.candidates || []).slice(0, 1);
  assert.ok(candidates.length > 0, 'flood intervention discovery returned no candidates');
  const evidenceStarted = Date.now();
  const evidence = await discoverCandidateUniverseEvidence({
    problem,
    candidates,
    rows: 3,
    maxCandidates: 1,
    maxQueriesPerSource: 3
  });
  const evidenceMs = Date.now() - evidenceStarted;
  const candidateEvidence = evidence.candidateEvidence[0];
  console.log(JSON.stringify({
    diagnostic: 'flood-evidence-isolation',
    discoveryMs,
    evidenceMs,
    candidateCount: discovery.candidates.length,
    sampledCandidate: candidates[0].name,
    queryLimitPerSource: 3,
    sourceDiagnostics: candidateEvidence.sourceDiagnostics,
    sourceSearches: candidateEvidence.sourceSearches.map(search => ({
      sourceId: search.sourceId,
      status: search.status,
      query: search.query,
      failureReason: search.failureReason || null,
      retryAfterMs: search.retryAfterMs ?? null,
      candidateLeads: search.candidatesReturned
    })),
    evidenceComplete: candidateEvidence.evidenceComplete
  }, null, 2));
  assert.equal(evidence.recommendationEligible, false);
  assert.equal(evidence.effectsImported, false);
});
