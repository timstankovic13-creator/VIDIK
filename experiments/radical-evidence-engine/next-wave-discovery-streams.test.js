'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildNextWaveDiscoveryPlans } = require('./next-wave-discovery-streams');

test('next-wave plans remain separate, bounded acquisition streams', () => {
  const plans = buildNextWaveDiscoveryPlans({
    problem: 'reduce violent crime',
    geography: 'Ottawa, Canada',
    mechanisms: ['focused deterrence', 'violence interruption'],
    controlledTerms: ['community violence', 'serious violence prevention', 'community violence'],
    jurisdictionTerms: { default: ['serious violence reduction', 'community safety'] },
    citedWorkIds: ['10.1234/example'],
    maxQueries: 2
  });
  assert.deepEqual(plans.map(plan => plan.id), [
    'controlled-vocabulary', 'citation-chain', 'causal-mechanism',
    'cross-jurisdiction', 'evaluation-first'
  ]);
  for (const plan of plans) {
    assert.ok(plan.queries.length <= 2);
    assert.equal(new Set(plan.queries.map(item => item.query)).size, plan.queries.length);
  }
  assert.equal(plans.find(plan => plan.id === 'citation-chain').queries[0].requiresSeed, true);
  assert.equal(plans.find(plan => plan.id === 'citation-chain').queries[0].seedIds[0], '10.1234/example');
  assert.match(plans.find(plan => plan.id === 'evaluation-first').queries[0].query, /impact evaluation measured outcomes/);
});

test('citation-chain stream does not fabricate searches without seed works', () => {
  const plans = buildNextWaveDiscoveryPlans({
    problem: 'reduce pedestrian injuries', geography: 'Ottawa, Canada',
    citedWorkIds: [], maxQueries: 3
  });
  assert.deepEqual(plans.find(plan => plan.id === 'citation-chain').queries, []);
});

test('next-wave plans reject missing context and unbounded budgets', () => {
  assert.throws(() => buildNextWaveDiscoveryPlans({ problem: 'crime' }), /problem-and-geography-required/);
  assert.throws(() => buildNextWaveDiscoveryPlans({
    problem: 'crime', geography: 'Ottawa', maxQueries: 20
  }), /query-budget-out-of-range/);
});
