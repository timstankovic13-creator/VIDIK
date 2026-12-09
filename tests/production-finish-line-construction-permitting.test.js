'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');
const { discoverCandidateEvidence } = require('../js/source-driven-evidence-discovery');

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

  // Continue from the successful discovery checkpoint into candidate-matched evidence acquisition.
  const candidate = result.candidates[0];
  const evidence = await discoverCandidateEvidence({ problem, candidate, rows: 5 });
  console.log(JSON.stringify({
    evidenceStage: {
      recommendationEligible: evidence.recommendationEligible,
      evidenceComplete: evidence.evidenceComplete,
      effectsImported: evidence.effectsImported,
      evidenceSourceCount: evidence.sourceSearches.length,
      successfulEvidenceSources: evidence.sourceSearches.filter(item => item.status !== 'search-failed').length,
      evidenceLeadCount: evidence.evidenceLeads.length,
      discoveryHash: evidence.discoveryHash
    }
  }, null, 2));

  assert.equal(evidence.recommendationEligible, false, 'evidence acquisition must not authorize a recommendation');
  assert.equal(evidence.evidenceComplete, true, 'candidate-matched evidence did not reach the sufficiency threshold');
  assert.equal(evidence.effectsImported, false, 'causal effects were imported during evidence acquisition');
  assert.ok(evidence.sourceSearches.length >= 2, 'evidence acquisition did not diversify sources');
  assert.ok(evidence.sourceSearches.some(item => item.status !== 'search-failed'), 'all evidence sources failed');
  assert.ok(evidence.discoveryHash, 'evidence discovery hash missing');
  assert.ok(evidence.evidenceLeads.every(lead => lead.evidenceLeadOnly === true && lead.causalEffectImported === false),
    'an evidence lead crossed the authority boundary');
});
