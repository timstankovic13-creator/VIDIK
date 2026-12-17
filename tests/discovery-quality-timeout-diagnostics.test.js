'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');

const CASES = [
  ['municipal', 'CA', 'reduce construction permitting delays'],
  ['municipal', 'UK', 'reduce air pollution'],
  ['research', 'UK', 'evaluate ways to reduce hospital waiting times'],
  ['research', 'CA', 'study interventions for opioid overdose prevention']
];

test('focused live diagnostics for the four timed-out canonical discovery cases', {
  concurrency: 4,
  timeout: 5 * 60 * 1000
}, async (t) => {
  const diagnostics = [];
  await Promise.all(CASES.map(async ([workspace, jurisdiction, problem], index) => {
    await t.test(`timeout case ${index + 1}/4 — ${workspace}/${jurisdiction}: ${problem}`, {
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
