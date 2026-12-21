'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');

// These are the five canonical problem profiles that previously hit the
// per-case deadline in the full 60-case sweep. Keep all five visible here;
// do not substitute easier cases or treat timeout as a successful empty result.
const CASES = [
  ['municipal', 'CA', 'reduce violent crime'],
  ['municipal', 'CA', 'reduce extreme heat illness'],
  ['municipal', 'CA', 'reduce wildfire smoke exposure'],
  ['municipal', 'US', 'reduce gun violence'],
  ['municipal', 'UK', 'reduce air pollution']
];

test('focused live diagnostics for the five timed-out canonical discovery cases', {
  concurrency: 2,
  timeout: 5 * 60 * 1000
}, async (t) => {
  const diagnostics = [];
  await Promise.all(CASES.map(async ([workspace, jurisdiction, problem], index) => {
    await t.test(`timeout case ${index + 1}/5 — ${workspace}/${jurisdiction}: ${problem}`, {
      timeout: 4 * 60 * 1000
    }, async (caseTest) => {
      const discovery = await discoverSourceDrivenInterventions({
        problem,
        jurisdiction,
        workspace,
        rows: 5,
        fetchImpl: globalThis.fetch,
        signal: caseTest.signal
      });
      assert.equal(discovery.problem, problem);
      assert.ok(discovery.discoveryHash);
      diagnostics.push({
        workspace,
        jurisdiction,
        problem,
        candidateCount: discovery.candidates?.length || 0,
        stoppingReason: discovery.interventionUniverse?.stoppingReason || null,
        missingFamilies: discovery.interventionUniverse?.missingInterventionFamilies || [],
        sourceSearches: (discovery.sourceSearches || []).map(source => ({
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
            query: attempt.query,
            queryLayer: attempt.queryLayer,
            queryPhase: attempt.queryPhase,
            status: attempt.status,
            recordsConsidered: attempt.recordsConsidered,
            extractedCandidates: attempt.extractedCandidates,
            rejectedByRelevance: attempt.rejectedByRelevance,
            candidatesReturned: attempt.candidatesReturned,
            failureClass: attempt.failureClass,
            failureStage: attempt.failureStage,
            failureReason: attempt.failureReason,
            failureStatus: attempt.failureStatus,
            providerReason: attempt.providerReason,
            retryAfterMs: attempt.retryAfterMs,
            terminal: attempt.terminal
          }))
        }))
      });
    });
  }));
  console.log('VIDIK_FOUR_TIMEOUT_CASE_DIAGNOSTICS=' + JSON.stringify(diagnostics, null, 2));
});
