'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');

// Reproduce the two latest timeouts alongside the slower cases that ran in
// the same four-worker windows of the canonical 60-case battery.
const CASES = [
  ['municipal', 'CA', 'reduce pedestrian injuries'],
  ['municipal', 'CA', 'reduce food insecurity'],
  ['municipal', 'CA', 'reduce extreme heat illness'],
  ['municipal', 'CA', 'reduce wildfire smoke exposure'],
  ['business', 'CA', 'reduce supply chain disruption'],
  ['business', 'CA', 'reduce energy costs'],
  ['business', 'UK', 'improve hiring success'],
  ['business', 'AU', 'reduce delivery delays']
];

function attemptTiming(attempt) {
  const provenance = attempt.provenance || {};
  const pages = Array.isArray(provenance.pageRetrievals) && provenance.pageRetrievals.length
    ? provenance.pageRetrievals
    : [provenance];
  const measured = pages.filter(page => Number.isFinite(page.providerRequestDurationMs));
  let providerHost = null;
  try {
    providerHost = new URL(provenance.finalUrl || provenance.requestedUrl).hostname;
  } catch (_) {}
  return {
    providerHost,
    providerRequestCount: measured.length,
    providerRequestDurationMs: measured.reduce((sum, page) => sum + page.providerRequestDurationMs, 0),
    providerQueueWaitMs: pages.reduce((sum, page) => sum + (Number(page.providerQueueWaitMs) || 0), 0),
    providerRetryCount: Number.isInteger(provenance.providerRetryCount) ? provenance.providerRetryCount : (Number.isInteger(attempt.providerRetryCount) ? attempt.providerRetryCount : null),
    providerAttemptDurationsMs: provenance.providerAttemptDurationsMs || attempt.providerAttemptDurationsMs || [],
    providerAttemptErrors: provenance.providerAttemptErrors || attempt.providerAttemptErrors || [],
    providerTotalAttemptDurationMs: provenance.providerTotalAttemptDurationMs ?? attempt.providerTotalAttemptDurationMs ?? null
  };
}

test('focused concurrency reproduction for the latest slow and timed-out canonical cases', {
  concurrency: 4,
  timeout: 10 * 60 * 1000
}, async (t) => {
  const diagnostics = [];
  await Promise.all(CASES.map(async ([workspace, jurisdiction, problem], index) => {
    await t.test(`timeout case ${index + 1}/8 — ${workspace}/${jurisdiction}: ${problem}`, {
      timeout: 4 * 60 * 1000
    }, async (caseTest) => {
      const caseStartedAt = Date.now();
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
        elapsedMs: Date.now() - caseStartedAt,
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
            terminal: attempt.terminal,
            ...attemptTiming(attempt)
          }))
        }))
      });
    });
  }));
  console.log('VIDIK_SLOW_CASE_CONCURRENCY_DIAGNOSTICS=' + JSON.stringify(diagnostics, null, 2));
});
