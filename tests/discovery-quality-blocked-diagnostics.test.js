'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  discoverSourceDrivenInterventions,
  taxonomyTerms,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');

const BLOCKED_CASES = [
  ['business', 'US', 'reduce customer churn'],
  ['business', 'UK', 'improve hiring success'],
  ['business', 'CA', 'improve accessibility for customers with disabilities'],
  ['research', 'UK', 'evaluate ways to reduce hospital waiting times'],
  ['research', 'CA', 'study energy poverty interventions']
];

test('diagnose provider failures and coverage gaps for the five blocked baseline problems', async () => {
  const diagnostics = [];
  for (const [workspace, jurisdiction, problem] of BLOCKED_CASES) {
    const discovery = await discoverSourceDrivenInterventions({
      problem, jurisdiction, workspace, rows: 5
    });
    const candidates = discovery.candidates || [];
    const families = [...new Set(candidates.flatMap(candidate => candidate.interventionFamily || []))];
    const expectedFamilies = expectedInterventionFamilies(problem, workspace);
    const expectedTerms = taxonomyTerms(problem, workspace).map(term => term.toLowerCase());
    const classHits = expectedTerms.filter(term => candidates.some(candidate =>
      String(candidate.name + ' ' + candidate.discoveryText).toLowerCase().includes(term)
    ));
    const sourceSearches = (discovery.sourceSearches || []).map(source => ({
      sourceId: source.sourceId,
      status: source.status,
      queriesAttempted: source.queriesAttempted,
      failedQueryCount: source.failedQueryCount,
      failureClasses: source.failureClasses,
      failureStages: source.failureStages,
      terminalFailure: source.terminalFailure,
      failureReason: source.failureReason,
      failureStatus: source.failureStatus,
      providerReason: source.providerReason,
      retryAfterMs: source.retryAfterMs,
      attempts: (source.attempts || []).map(attempt => ({
        queryLayer: attempt.queryLayer,
        queryPhase: attempt.queryPhase,
        status: attempt.status,
        recordsConsidered: attempt.recordsConsidered,
        extractedCandidates: attempt.extractedCandidates,
        rejectedByRelevance: attempt.rejectedByRelevance,
        rejectedCandidateSamples: attempt.rejectedCandidateSamples,
        candidatesReturned: attempt.candidatesReturned,
        extractionDiagnostics: attempt.extractionDiagnostics,
        failureClass: attempt.failureClass,
        failureStage: attempt.failureStage,
        terminal: attempt.terminal,
        failureReason: attempt.failureReason,
        failureStatus: attempt.failureStatus,
        providerReason: attempt.providerReason,
        retryAfterMs: attempt.retryAfterMs
      }))
    }));
    assert.ok(discovery.discoveryHash, 'missing discovery hash for ' + problem);
    assert.ok(candidates.every(candidate => candidate.discovery?.leadOnly === true));
    assert.ok(candidates.every(candidate => candidate.discovery?.effectsImported === false));
    diagnostics.push({
      workspace, jurisdiction, problem,
      candidateCount: candidates.length,
      observedFamilies: families,
      missingExpectedFamilies: expectedFamilies.filter(family => !families.includes(family)),
      expectedClassHits: classHits,
      missingExpectedClasses: expectedTerms.filter(term => !classHits.includes(term)),
      sourceSearches
    });
  }
  console.log('VIDIK_BLOCKED_PROBLEM_DIAGNOSTICS=' + JSON.stringify(diagnostics, null, 2));
});
