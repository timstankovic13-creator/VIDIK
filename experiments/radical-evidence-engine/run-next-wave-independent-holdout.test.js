'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluatePositiveControl, summarizeHoldout } = require('./run-next-wave-independent-holdout');

test('positive control fails when baseline produced no candidates even if experimental arms did', () => {
  const result = evaluatePositiveControl({
    caseType: 'positive-control', baselineCandidateCount: 0,
    arms: [{ id: 'baseline', status: 'executed-empty' }, { id: 'semantic-vocabulary', status: 'completed-with-candidates' }]
  });
  assert.equal(result.passed, false);
  assert.equal(result.reason, 'baseline-produced-no-candidates');
});

test('positive control fails closed when provider prevented baseline execution', () => {
  const result = evaluatePositiveControl({
    caseType: 'positive-control', baselineCandidateCount: 0,
    arms: [{ id: 'baseline', status: 'provider-failed' }]
  });
  assert.equal(result.passed, false);
  assert.equal(result.reason, 'baseline-provider-unavailable');
});

test('positive control requires its known relevant baseline anchor, not just any catalogue record', () => {
  const result = evaluatePositiveControl({
    caseType: 'positive-control',
    baselineCandidateCount: 2,
    expectedBaselineCandidateNames: ['Family Violence Prevention Investment: Currently funded projects'],
    arms: [{ id: 'baseline', status: 'completed-with-candidates', candidateNames: ['Generic family services directory', 'Family violence statistics'] }]
  });
  assert.equal(result.passed, false);
  assert.equal(result.reason, 'expected-baseline-anchor-not-found');
  const summary = summarizeHoldout([{
    caseType: 'positive-control', problem: 'known control',
    expectedBaselineCandidateNames: ['Expected program lead'],
    baselineCandidateCount: 2, maxQueriesPerSourcePerArm: 2,
    combinedIncrementalUniqueCandidates: 0, duplicateAppearances: 0,
    citationChainSeedCount: 0, citationChainReferenceCount: 0,
    citationChainFailedRequests: 0,
    arms: [{ id: 'baseline', status: 'completed-with-candidates',
      candidateNames: ['Unrelated catalogue record'], plannedQueryCount: 1,
      executedQueries: 1, failedRequests: 0 }]
  }]);
  assert.equal(summary.positiveControlPassed, false);
  assert.equal(summary.positiveControlResults[0].reason, 'expected-baseline-anchor-not-found');
});

test('positive control matches its expected anchor despite canonical-name punctuation normalization', () => {
  const result = evaluatePositiveControl({
    caseType: 'positive-control', baselineCandidateCount: 1,
    expectedBaselineCandidateNames: ['Family Violence Prevention Investment: Currently funded projects'],
    arms: [{ id: 'baseline', status: 'completed-with-candidates',
      candidateNames: ['family violence prevention investment currently funded projects'] }]
  });
  assert.equal(result.passed, true);
  assert.equal(result.reason, 'expected-baseline-anchor-found');
});

test('independent holdout yield excludes the positive control case', () => {
  const arm = (id, count) => ({
    id, plannedQueryCount: 1, executedQueries: 1, failedRequests: 0,
    rateLimitedRequests: 0, cooldownSuppressedQueries: 0, actualHttpFailures: 0,
    actualRateLimitedResponses: 0, actualGatewayResponses: 0, actualConflictResponses: 0,
    uniqueCandidates: count, incrementalUniqueCandidates: count
  });
  const independent = {
    caseType: 'independent-holdout', problem: 'unseen problem',
    maxQueriesPerSourcePerArm: 2, combinedIncrementalUniqueCandidates: 3,
    duplicateAppearances: 1, citationChainSeedCount: 0, citationChainReferenceCount: 0,
    citationChainFailedRequests: 0, arms: [arm('baseline', 1), arm('semantic-vocabulary', 3)]
  };
  const control = {
    caseType: 'positive-control', problem: 'known positive control',
    maxQueriesPerSourcePerArm: 2, baselineCandidateCount: 1,
    combinedIncrementalUniqueCandidates: 99, duplicateAppearances: 99,
    citationChainSeedCount: 1, citationChainReferenceCount: 2, citationChainFailedRequests: 0,
    arms: [arm('baseline', 1), arm('semantic-vocabulary', 99)]
  };
  const summary = summarizeHoldout([independent, control]);
  assert.equal(summary.totalCases, 2);
  assert.equal(summary.cases, 1);
  assert.equal(summary.positiveControlCases, 1);
  assert.equal(summary.positiveControlPassed, true);
  assert.equal(summary.incrementalUniqueCandidates, 3);
  assert.equal(summary.casesWithIncrementalCandidates, 1);
  assert.equal(summary.citationChainSeedRequests, 0);
  const semantic = summary.streamSummary.find(item => item.id === 'semantic-vocabulary');
  assert.equal(semantic.casesExecuted, 1);
  assert.equal(semantic.incrementalCandidatesVsBaseline, 3);
});
