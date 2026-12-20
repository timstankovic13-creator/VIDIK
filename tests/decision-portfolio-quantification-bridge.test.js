'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { buildDecisionAnalysisInputs } = require('../js/decision-quantification');

const schedule = (id, resource, effect) => ({
  id, name: id, status: 'ADMISSIBLE', effectUnit: 'incidents avoided', resourceUnit: 'CAD',
  marginalReturns: [{ resource, effect, uncertainty: { low: effect * 0.8, high: effect * 1.2 }, verified: true, evidenceIds: [id+'-causal',id+'-capacity',id+'-activity'], sourceIds: ['study-a','study-b'], independenceGroups: ['research-group-a','government-group-b'] }]
});
const assumptions = { effectsAdditive: true, interactionEvidenceIds: ['interaction-a','interaction-b'], interactionIndependenceGroups: ['research-group-a','government-group-b'] };

test('portfolio allocation is exposed through the quantitative decision bridge when evidence-backed tranches are supplied', () => {
  const result = buildDecisionAnalysisInputs({ candidates: [], budget: { amount: 100000, unit: 'CAD' }, portfolioModels: [schedule('prevention',40000,8),schedule('outreach',50000,15)], portfolioAssumptions: assumptions });
  assert.equal(result.portfolioOptimization.status, 'OPTIMIZED');
  assert.equal(result.portfolioOptimization.scenarios.point.totalEffect, 23);
  assert.equal(result.portfolioOptimization.recommendationEligible, false);
});

test('portfolio allocation remains inactive unless evidence-backed tranche schedules are supplied', () => {
  const result = buildDecisionAnalysisInputs({ candidates: [], budget: { amount: 100000, unit: 'CAD' } });
  assert.equal(result.portfolioOptimization.status, 'NOT_ACTIVATED');
});
