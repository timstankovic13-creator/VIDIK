'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { buildDecisionChallenge } = require('../js/decision-challenge');

const base = {
  run: {
    statusQuo: { explicit: true },
    candidates: [
      { id: 'a', evidenceState: 'evidence-complete', evidence: [{ sourceId: 'study-a', independenceGroup: 'research-a' }, { sourceId: 'report-b', independenceGroup: 'research-b' }] },
      { id: 'b', evidenceState: 'evidence-gap', evidence: [{ sourceId: 'study-c', independenceGroup: 'research-c' }] }
    ],
    sourceSearches: [{ sourceId: 'provider-x', status: 'searched' }],
    analysis: { status: 'complete', recommendationFlip: false, voi: { status: 'complete' } }
  },
  promotion: { promotedCount: 1 },
  transfer: { results: [] },
  operational: { blockers: [] },
  readiness: { complete: true, checks: { discovery: true, evidence: true } }
};

test('clear decision challenge does not alter recommendation eligibility or import effects', () => {
  const result = buildDecisionChallenge(base);
  assert.equal(result.schemaVersion, 'vidik.decision-challenge.v1');
  assert.equal(result.recommendationChanged, false);
  assert.equal(result.recommendationEligibilityChanged, false);
  assert.equal(result.effectsImported, false);
  assert.equal(result.status, 'MATERIAL_CHALLENGES');
  assert.ok(result.challenges.some(item => item.id === 'candidate-evidence-gaps'));
  assert.ok(result.challenges.some(item => item.id === 'single-source-support'));
  const unsupported = buildDecisionChallenge({
    ...base,
    run: { ...base.run, candidates: [{ id: 'c', evidenceState: 'potential', evidence: [{ sourceId: 'lead-only', evidenceLeadOnly: true }] }] }
  });
  assert.ok(unsupported.challenges.some(item => item.id === 'single-source-support'),
    'candidates with no identifiable independent evidence group must be challenged, not silently omitted');
});

test('hostile or incomplete decision inputs surface explicit blocking challenges', () => {
  const result = buildDecisionChallenge({
    run: {
      statusQuo: { explicit: false },
      candidates: [],
      sourceSearches: [{ sourceId: 'x', status: 'search-failed' }, { sourceId: 'y', status: 'not-searched' }],
      analysis: { status: 'incomplete', recommendationFlip: true, voi: { status: 'not-computable' } }
    },
    promotion: { promotedCount: 0 },
    transfer: { results: [{ city: 'Example City', intervention: 'program' }] },
    operational: { blockers: ['no-candidates', 'status-quo-not-explicit'] },
    readiness: { complete: false, checks: { discovery: false, evidence: false } }
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockingCount >= 3);
  assert.ok(result.challenges.some(item => item.id === 'source-retrieval-failures'));
  assert.ok(result.challenges.some(item => item.id === 'required-sources-unsearched'));
  assert.ok(result.challenges.some(item => item.id === 'recommendation-sensitive-to-assumptions'));
  assert.ok(result.challenges.some(item => item.id === 'transfer-leads-not-local-proof'));
});

test('challenge hash is deterministic for the same decision inputs', () => {
  assert.equal(buildDecisionChallenge(base).challengeHash, buildDecisionChallenge(base).challengeHash);
});

test('challenge output remains advisory and does not mutate supplied decision inputs', () => {
  const before = JSON.stringify(base);
  buildDecisionChallenge(base);
  assert.equal(JSON.stringify(base), before);
});
