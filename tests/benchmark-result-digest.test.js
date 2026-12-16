'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { benchmarkResultEntries, benchmarkResultDifferences, benchmarkResultDigest } = require('../js/benchmark-result-digest');

function result(problem, candidateCount = 2) {
  return {
    workspace: 'municipal',
    jurisdiction: 'CA',
    problem,
    candidateCount,
    actionableCount: 1,
    titleOnlyActionableCount: 0,
    descriptionSupportedActionableCount: 1,
    expectedClassHits: ['program'],
    expectedFamilyHits: ['prevention'],
    expectedFamilyCoverage: 0.5,
    relevantCount: 1,
    productionRelevantCount: 1,
    candidateQualityDefects: [],
    interventionFamilies: ['prevention'],
    topCandidates: [{ title: 'Example intervention' }],
    evidenceLeads: [],
    independentEvidenceSources: 0,
    evidenceComplete: false,
    grade: 'USEFUL-INCOMPLETE',
    discoveryState: 'candidate-limit',
    discoveryStages: {
      sourceCount: 2,
      queryAttempts: 3,
      retrievalFailures: 0,
      failedSources: [],
      sourceFailureClasses: [],
      successfulQueriesWithNoRecords: 1,
      catalogQueries: 3,
      catalogRecordsConsidered: 2,
      catalogRecordsWithCandidates: 1,
      catalogExtractedCandidates: 1,
      catalogRejectedByRelevance: 0,
      extractionRejections: []
    }
  };
}

test('benchmark digest is stable and exposes one fingerprint per problem', () => {
  const results = [result('reduce violent crime'), result('reduce pedestrian injuries')];
  const first = benchmarkResultEntries(results);
  assert.deepEqual(first, benchmarkResultEntries(results));
  assert.equal(first.length, 2);
  assert.equal(new Set(first.map(entry => entry.key)).size, 2);
  assert.equal(benchmarkResultDigest(results), benchmarkResultDigest(results));
});

test('per-problem fingerprints isolate a changed benchmark case', () => {
  const captured = [result('reduce violent crime'), result('reduce pedestrian injuries')];
  const replayed = [result('reduce violent crime'), result('reduce pedestrian injuries', 3)];
  const expected = new Map(benchmarkResultEntries(captured).map(entry => [entry.key, entry.sha256]));
  const actual = new Map(benchmarkResultEntries(replayed).map(entry => [entry.key, entry.sha256]));
  const differences = [...expected.keys()].filter(key => expected.get(key) !== actual.get(key));
  assert.deepEqual(differences, ['municipal|CA|reduce pedestrian injuries']);
  assert.deepEqual(benchmarkResultDifferences(captured, replayed), [{ key: 'municipal|CA|reduce pedestrian injuries', differingFields: ['candidateCount'] }]);
  assert.notEqual(benchmarkResultDigest(captured), benchmarkResultDigest(replayed));
});
