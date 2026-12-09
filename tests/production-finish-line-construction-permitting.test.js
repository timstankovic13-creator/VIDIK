'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');

test('focused live discovery: Canadian construction permitting delays', async () => {
  const problem = 'reduce construction permitting delays';
  const jurisdiction = 'CA';
  const result = await discoverSourceDrivenInterventions({ problem, jurisdiction, rows: 10 });

  const diagnostics = result.sourceSearches.map(source => ({
    sourceId: source.sourceId,
    status: source.status,
    queriesAttempted: source.queriesAttempted,
    failedQueryCount: source.failedQueryCount,
    candidatesReturned: source.candidatesReturned,
    failureClasses: source.failureClasses,
    attempts: (source.attempts || [])
      .filter(attempt => attempt.status === 'search-failed' || attempt.recordsConsidered > 0 || attempt.extractedCandidates > 0)
      .slice(0, 10)
      .map(attempt => ({
        query: attempt.query,
        status: attempt.status,
        failureClass: attempt.failureClass,
        failureReason: attempt.failureReason,
        recordsConsidered: attempt.recordsConsidered,
        extractedCandidates: attempt.extractedCandidates,
        rejectedByRelevance: attempt.rejectedByRelevance,
        candidatesReturned: attempt.candidatesReturned,
        rejectionReasons: attempt.extractionDiagnostics?.rejectionReasons
      }))
  }));

  console.log(JSON.stringify({
    case: `${jurisdiction}:${problem}`,
    recommendationEligible: result.recommendationEligible,
    discoveryHash: result.discoveryHash,
    interventionLeadCount: result.candidates.length,
    diagnostics
  }, null, 2));

  assert.equal(result.problem, problem);
  assert.equal(result.recommendationEligible, false, 'discovery must not authorize a recommendation');
  assert.ok(result.sourceSearches.length > 0, 'no intervention sources were searched');
  assert.ok(result.discoveryHash, 'missing discovery hash');
  assert.ok(result.candidates.length > 0,
    `no intervention leads survived extraction/relevance; diagnostics=${JSON.stringify(diagnostics)}`);
  assert.ok(result.candidates.every(candidate => candidate.discovery?.leadOnly === true),
    'a candidate escaped the lead-only boundary');
  assert.ok(result.candidates.every(candidate => candidate.discovery?.effectsImported === false),
    'an effect was imported during discovery');
});
