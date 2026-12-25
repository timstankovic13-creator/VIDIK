'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planAdaptiveRetrieval } = require('./adaptive-retrieval');

test('targets missing intervention families and continues best-yielding strategy', () => {
  const result = planAdaptiveRetrieval({
    problem:'reduce pedestrian injuries', geography:'Ontario, Canada',
    arms:[
      {id:'baseline',requestCount:2,uniqueCandidates:1,missingFamilies:['infrastructure','regulatory']},
      {id:'intervention-first',requestCount:2,uniqueCandidates:3,missingFamilies:['infrastructure']}
    ]
  });
  assert.ok(result.actions.some(x => x.type === 'continue-promising-strategy' && x.arm === 'intervention-first'));
  assert.ok(result.nextQueries.some(q => q.includes('infrastructure')));
  assert.ok(result.guardrails.some(x => x.includes('No relevance-filter relaxation')));
});

test('changes formulation when all first-round streams return zero candidates', () => {
  const result = planAdaptiveRetrieval({
    problem:'improve municipal drinking water quality', geography:'Ontario, Canada',
    arms:[{id:'baseline',requestCount:4,uniqueCandidates:0},{id:'hybrid',requestCount:4,uniqueCandidates:0}]
  });
  assert.ok(result.nextQueries.some(q => q.includes('implemented program evaluation')));
});

test('does not automatically retry failed sources', () => {
  const result = planAdaptiveRetrieval({
    problem:'improve transit', geography:'Ottawa, Canada',
    arms:[{id:'baseline',sourceDiagnostics:[{sourceId:'catalogue-x',failures:2}]}]
  });
  assert.ok(result.actions.some(x => x.type === 'source-health-investigation' && x.executeAutomatically === false));
});
