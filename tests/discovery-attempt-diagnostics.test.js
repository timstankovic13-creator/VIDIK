'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeSourceSearchAttempts } = require('../js/discovery-attempt-diagnostics');

test('preserves provider failure class, stage, HTTP status, retry and empty-query diagnostics', () => {
  const [summary] = summarizeSourceSearchAttempts([{
    sourceId: 'crossref-works', status: 'search-failed', queryBudget: 4, queriesAttempted: 3,
    attempts: [
      { query: 'air pollution low emission zones', queryLayer: 'family-expansion', status: 'search-failed', failureClass: 'rate-limited', failureStage: 'retrieval', failureStatus: 429, providerReason: 'Too Many Requests', retryAfterMs: 15000 },
      { query: 'air pollution emissions', queryLayer: 'taxonomy', status: 'search-failed', failureClass: 'upstream-server', failureStage: 'retrieval', failureStatus: 503 },
      { query: 'air pollution clean air zones', queryLayer: 'recall', status: 'searched-empty' }
    ]
  }]);
  assert.equal(summary.sourceId, 'crossref-works');
  assert.deepEqual(summary.attemptStatusCounts, { 'search-failed': 2, 'searched-empty': 1 });
  assert.deepEqual(summary.failureClasses, { 'rate-limited': 1, 'upstream-server': 1 });
  assert.deepEqual(summary.failureStages, { retrieval: 2 });
  assert.deepEqual(summary.failureStatuses, { '429': 1, '503': 1 });
  assert.equal(summary.failedAttempts[0].retryAfterMs, 15000);
  assert.equal(summary.emptyAttempts[0].query, 'air pollution clean air zones');
});

test('does not invent missing failure classes or HTTP statuses', () => {
  const [summary] = summarizeSourceSearchAttempts([{ sourceId: 'unknown-provider', attempts: [{ query: 'test', status: 'search-failed', failureReason: 'request failed' }] }]);
  assert.deepEqual(summary.failureClasses, { unclassified: 1 });
  assert.deepEqual(summary.failureStatuses, { 'no-http-status': 1 });
  assert.equal(summary.failedAttempts[0].failureClass, null);
  assert.equal(summary.failedAttempts[0].failureStatus, null);
});

test('handles missing source and attempt records', () => {
  assert.deepEqual(summarizeSourceSearchAttempts(), []);
  assert.deepEqual(summarizeSourceSearchAttempts([{}])[0].failedAttempts, []);
});
