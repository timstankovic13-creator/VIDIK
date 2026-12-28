'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compareCombinedStreams } = require('./combined-stream-evaluation');

test('combined streams deduplicate overlap and expose incremental candidates without relaxing relevance', () => {
  const result = compareCombinedStreams([
    { id: 'baseline', requestCount: 4, failedRequests: 0, expectedFamilies: ['safety','health'], candidates: [
      { id: 'a', name: 'Community Safety Program', family: ['safety'] }
    ] },
    { id: 'intervention-first', requestCount: 4, failedRequests: 1, expectedFamilies: ['safety','health'], candidates: [
      { id: 'a2', name: 'community safety program', family: ['safety'] },
      { id: 'b', name: 'Community Paramedicine', family: ['health'] }
    ] },
    { id: 'mechanism-first', requestCount: 4, failedRequests: 0, expectedFamilies: ['safety','health'], candidates: [
      { id: 'b2', name: 'Community Paramedicine', family: ['health'] },
      { id: 'c', name: 'Youth Violence Interruption', family: ['safety'] }
    ] },
    { id: 'hybrid', requestCount: 4, failedRequests: 0, expectedFamilies: ['safety','health'], candidates: [
      { id: 'd', name: 'Community Paramedicine', family: ['health'] }
    ] }
  ]);
  assert.equal(result.baseline.uniqueCandidates, 1);
  assert.equal(result.combined.uniqueCandidates, 3);
  assert.equal(result.combined.incrementalUniqueCandidates, 2);
  assert.equal(result.combined.duplicateCandidateCount, 3);
  assert.deepEqual(result.combined.families, ['health','safety']);
  assert.equal(result.combined.familyCoverageRatio, 1);
  assert.equal(result.combined.failedRequests, 1);
  assert.equal(result.combined.requests, 16);
  assert.equal(result.incrementalByStream.find(x => x.id === 'mechanism-first').novelVsBaseline, 2);
});

test('combined stream evaluator fails closed when no baseline control is supplied', () => {
  assert.throws(() => compareCombinedStreams([{ id: 'mechanism-first', candidates: [] }]), /baseline-required/);
});

test('a zero-yield union is not reported as improvement', () => {
  const result = compareCombinedStreams([
    { id: 'baseline', candidates: [{ name: 'Existing program', family: ['health'] }] },
    { id: 'intervention-first', candidates: [{ name: 'Existing program', family: ['health'] }] }
  ]);
  assert.equal(result.combined.incrementalUniqueCandidates, 0);
  assert.equal(result.interpretation, 'no-incremental-discovery-demonstrated');
});
