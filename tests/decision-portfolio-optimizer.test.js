'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { evaluatePortfolioAllocation, validatePortfolioInputs } = require('../js/decision-portfolio-optimizer');

const sources = ['trial-a', 'registry-b'];
const segment = (resource, effect, low, high, prefix) => ({
  resource, effect, uncertainty: { low, high }, verified: true,
  evidenceIds: [prefix + '-causal', prefix + '-capacity', prefix + '-activity'],
  sourceIds: sources, independenceGroups: ['research-group-a','government-group-b']
});
const candidates = [
  { id: 'prevention', name: 'Prevention', status: 'ADMISSIBLE', effectUnit: 'serious incidents avoided', resourceUnit: 'CAD', marginalReturns: [segment(40000, 8, 6, 10, 'p1'), segment(40000, 4, 2, 6, 'p2')] },
  { id: 'outreach', name: 'Targeted outreach', status: 'ADMISSIBLE', effectUnit: 'serious incidents avoided', resourceUnit: 'CAD', marginalReturns: [segment(50000, 15, 12, 18, 'o1'), segment(50000, 5, 3, 7, 'o2')] }
];
const assumptions = { effectsAdditive: true, interactionEvidenceIds: ['interaction-a', 'interaction-b'], interactionIndependenceGroups: ['research-group-a', 'government-group-b'] };

test('evidence-gated portfolio optimizer allocates budget across candidate tranches without inventing curves', () => {
  const result = evaluatePortfolioAllocation({ budget: { amount: 90000, unit: 'CAD' }, candidates, assumptions });
  assert.equal(result.status, 'OPTIMIZED');
  assert.equal(result.scenarios.point.totalEffect, 23);
  assert.equal(result.scenarios.point.budgetUsed, 90000);
  assert.equal(result.scenarios.point.selected.length, 2);
  assert.deepEqual(result.scenarios.point.selected.map(item => item.candidateId).sort(), ['outreach', 'prevention']);
  assert.equal(result.scenarios.point.remainingBudget, 0);
  assert.equal(result.recommendationEligible, false);
  assert.equal(result.effectsImported, false);
});

test('uncertainty scenarios expose allocation flips instead of hiding sensitivity', () => {
  const sensitive = [
    { ...candidates[0], marginalReturns: [segment(50000, 10, 2, 18, 'p1')] },
    { ...candidates[1], marginalReturns: [segment(50000, 9, 8, 10, 'o1')] }
  ];
  const result = evaluatePortfolioAllocation({ budget: { amount: 50000, unit: 'CAD' }, candidates: sensitive, assumptions });
  assert.equal(result.status, 'OPTIMIZED');
  assert.equal(result.allocationSensitiveToUncertainty, true);
  assert.equal(result.robust, false);
  assert.notEqual(result.scenarios.downside.selected[0].candidateId, result.scenarios.upside.selected[0].candidateId);
});

test('portfolio fails closed for missing independent evidence or interaction evidence', () => {
  const invalid = [{ ...candidates[0], marginalReturns: [{ ...candidates[0].marginalReturns[0], sourceIds: ['only-one'], independenceGroups: ['one-group'] }] }];
  const result = evaluatePortfolioAllocation({ budget: { amount: 50000, unit: 'CAD' }, candidates: invalid, assumptions: { effectsAdditive: true, interactionEvidenceIds: [], interactionSourceIds: [] } });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.recommendationEligible, false);
  assert.ok(result.validation.failures.length > 0);
});

test('portfolio refuses incomparable outcomes and incompatible resource units', () => {
  const result = evaluatePortfolioAllocation({
    budget: { amount: 90000, unit: 'CAD' },
    candidates: [candidates[0], { ...candidates[1], effectUnit: 'housing stability probability' }],
    assumptions
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.validation.failures.some(item => item.reasons.includes('incomparable-effect-units')));
});

test('portfolio optimizer enforces sequential tranches and exact bounded search', () => {
  const sequential = [{ ...candidates[0], marginalReturns: [segment(30000, 2, 1, 3, 'first'), segment(40000, 100, 90, 110, 'second')] }];
  const result = evaluatePortfolioAllocation({ budget: { amount: 40000, unit: 'CAD' }, candidates: sequential, assumptions });
  assert.equal(result.status, 'OPTIMIZED');
  assert.deepEqual(result.scenarios.point.selected.map(item => item.segmentIndex), [0]);
  assert.equal(result.scenarios.point.opportunityCosts[0].candidateId, 'prevention');
  assert.equal(result.scenarios.point.opportunityCosts[0].foregoneNextTrancheEffect, 100);
});


test('portfolio requires two distinct source identifiers for every marginal tranche', () => {
  for (const sourceIds of [[], ['single-source'], ['same-source', 'same-source']]) {
    const invalid = [{ ...candidates[0], marginalReturns: [{ ...candidates[0].marginalReturns[0], sourceIds }] }];
    const result = evaluatePortfolioAllocation({ budget: { amount: 50000, unit: 'CAD' }, candidates: invalid, assumptions });
    assert.equal(result.status, 'BLOCKED');
    assert.ok(result.validation.failures.some(item => item.reasons.some(reason => reason.includes('source-lineage-incomplete'))));
  }
});

test('portfolio search enforces its state limit while expanding, not after materializing the full layer', () => {
  const { optimizeScenario } = require('../js/decision-portfolio-optimizer');
  const manySegments = [{ id: 'bounded', name: 'Bounded', effectUnit: 'incidents avoided', resourceUnit: 'CAD', segments: [
    { index: 0, resource: 1, effect: 1, low: 1, high: 1, evidenceIds: [], sourceIds: [], independenceGroups: [] },
    { index: 1, resource: 2, effect: 2, low: 2, high: 2, evidenceIds: [], sourceIds: [], independenceGroups: [] },
    { index: 2, resource: 3, effect: 3, low: 3, high: 3, evidenceIds: [], sourceIds: [], independenceGroups: [] }
  ] }];
  const result = optimizeScenario(manySegments, 10, 'effect', 2);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reason, 'portfolio-state-space-limit-exceeded');
  assert.equal(result.stateCount, 3);
});
