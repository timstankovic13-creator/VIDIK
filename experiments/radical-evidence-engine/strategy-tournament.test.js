'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  compileEvidenceRequirements, buildRetrievalArms, reciprocalRankFusion,
  scoreArmYield, chooseNextArms, classifyFailureStage
} = require('./strategy-tournament');

test('compiles a complete typed evidence requirement set without treating unknown as zero', () => {
  const requirements = compileEvidenceRequirements({
    problem: 'reduce violent crime', geography: 'Ottawa, Canada', horizon: '3 years',
    mechanisms: ['retaliation risk'], interventions: ['community violence intervention']
  });
  assert.ok(requirements.length >= 12);
  assert.equal(requirements.find(x => x.type === 'causal-effect').status, 'unknown');
  assert.ok(requirements.every(x => x.required === true));
  assert.ok(requirements.some(x => x.type === 'counter-evidence'));
});

test('builds independent retrieval arms rather than a single blended query', () => {
  const arms = buildRetrievalArms({
    problem: 'reduce pedestrian injuries', geography: 'Ottawa',
    mechanisms: ['vehicle speed'], interventionFamilies: ['protected intersections'],
    localTerms: ['Vision Zero', 'road safety']
  });
  assert.deepEqual(arms.map(x => x.id), ['exact', 'synonym', 'mechanism', 'intervention', 'implementation', 'counter']);
  assert.ok(arms.find(x => x.id === 'mechanism').queries[0].includes('vehicle speed'));
});

test('reciprocal rank fusion rewards independent agreement and preserves provenance', () => {
  const fused = reciprocalRankFusion([
    { arm: 'lexical', results: [{ id: 'A' }, { id: 'B' }] },
    { arm: 'semantic', results: [{ id: 'B' }, { id: 'C' }] }
  ], { k: 1 });
  assert.equal(fused[0].id, 'B');
  assert.equal(fused[0].appearances.length, 2);
});

test('arm yield measures useful unique records per request', () => {
  const result = scoreArmYield({
    retrieved: [{ id: 'a' }, { id: 'a' }, { id: 'b' }],
    accepted: [{ id: 'a' }, { id: 'a' }, { id: 'b' }],
    rejected: [], requestCount: 2
  });
  assert.equal(result.accepted, 2);
  assert.equal(result.usefulPerRequest, 1);
});

test('adaptive allocation chooses only productive non-exhausted arms', () => {
  assert.deepEqual(chooseNextArms([
    { id: 'a', usefulPerRequest: 0.8 },
    { id: 'b', usefulPerRequest: 0.2, exhausted: true },
    { id: 'c', usefulPerRequest: 0.1 }
  ], { maxArms: 2 }), ['a', 'c']);
});

test('failure taxonomy separates rate limiting from extraction and transportability', () => {
  assert.equal(classifyFailureStage({ stage: 'retrieval', status: 429 }).class, 'provider-rate-limit');
  assert.equal(classifyFailureStage({ stage: 'extraction', error: 'schema-mismatch' }).stage, 'extraction');
  assert.equal(classifyFailureStage({ stage: 'transportability', error: 'jurisdiction-not-supported' }).stage, 'transportability');
});
