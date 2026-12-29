'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CASES, SOURCE_IDS, MAX_QUERIES_PER_SOURCE_PER_ARM } = require('./run-fresh-independent-holdout');

test('fresh holdout contains eight unseen independent problems and one separate positive control', () => {
  const independent = CASES.filter(item => !item.positiveControl);
  const controls = CASES.filter(item => item.positiveControl);
  assert.equal(independent.length, 8);
  assert.equal(controls.length, 1);
  assert.equal(controls[0].problem, 'reduce intimate partner violence');
  assert.equal(new Set(independent.map(item => item.problem)).size, 8);
});

test('fresh holdout uses governed Canadian discovery sources and a bounded per-arm query budget', () => {
  assert.deepEqual(SOURCE_IDS, ['ca-program-discovery', 'ca-ontario-program-discovery']);
  assert.equal(MAX_QUERIES_PER_SOURCE_PER_ARM, 1);
});

test('fresh holdout problem set does not reuse the prior next-wave independent prompts', () => {
  const prior = new Set([
    'reduce road salt runoff into freshwater',
    'reduce construction and demolition waste',
    'reduce extreme urban heat exposure',
    'improve public library access in underserved neighbourhoods',
    'reduce basement flooding from intense rainfall',
    'improve employment access for recent immigrants'
  ]);
  assert.ok(CASES.filter(item => !item.positiveControl).every(item => !prior.has(item.problem)));
});
