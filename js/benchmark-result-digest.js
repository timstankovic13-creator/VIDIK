'use strict';

const crypto = require('node:crypto');

function benchmarkResultProjection(result) {
  return {
    workspace: result.workspace,
    jurisdiction: result.jurisdiction,
    problem: result.problem,
    candidateCount: result.candidateCount,
    actionableCount: result.actionableCount,
    titleOnlyActionableCount: result.titleOnlyActionableCount,
    descriptionSupportedActionableCount: result.descriptionSupportedActionableCount,
    expectedClassHits: result.expectedClassHits,
    expectedFamilyHits: result.expectedFamilyHits,
    expectedFamilyCoverage: result.expectedFamilyCoverage,
    relevantCount: result.relevantCount,
    productionRelevantCount: result.productionRelevantCount,
    candidateQualityDefects: result.candidateQualityDefects,
    interventionFamilies: result.interventionFamilies,
    topCandidates: result.topCandidates,
    evidenceLeads: result.evidenceLeads,
    independentEvidenceSources: result.independentEvidenceSources,
    evidenceComplete: result.evidenceComplete,
    grade: result.grade,
    discoveryState: result.discoveryState,
    discoveryStages: {
      sourceCount: result.discoveryStages.sourceCount,
      queryAttempts: result.discoveryStages.queryAttempts,
      retrievalFailures: result.discoveryStages.retrievalFailures,
      failedSources: result.discoveryStages.failedSources,
      sourceFailureClasses: result.discoveryStages.sourceFailureClasses,
      successfulQueriesWithNoRecords: result.discoveryStages.successfulQueriesWithNoRecords,
      catalogQueries: result.discoveryStages.catalogQueries,
      catalogRecordsConsidered: result.discoveryStages.catalogRecordsConsidered,
      catalogRecordsWithCandidates: result.discoveryStages.catalogRecordsWithCandidates,
      catalogExtractedCandidates: result.discoveryStages.catalogExtractedCandidates,
      catalogRejectedByRelevance: result.discoveryStages.catalogRejectedByRelevance,
      extractionRejections: result.discoveryStages.extractionRejections
    }
  };
}

function benchmarkResultEntries(results) {
  return results.map(result => {
    const projection = benchmarkResultProjection(result);
    return {
      key: [projection.workspace, projection.jurisdiction, projection.problem].join('|'),
      sha256: crypto.createHash('sha256').update(JSON.stringify(projection)).digest('hex')
    };
  });
}

function benchmarkResultDifferences(expectedResults, actualResults) {
  const expected = new Map(expectedResults.map(result => {
    const projection = benchmarkResultProjection(result);
    return [[projection.workspace, projection.jurisdiction, projection.problem].join('|'), projection];
  }));
  const actual = new Map(actualResults.map(result => {
    const projection = benchmarkResultProjection(result);
    return [[projection.workspace, projection.jurisdiction, projection.problem].join('|'), projection];
  }));
  const keys = [...new Set([...expected.keys(), ...actual.keys()])];
  return keys.flatMap(key => {
    const before = expected.get(key);
    const after = actual.get(key);
    if (!before || !after) return [{ key, missingFrom: before ? 'actual' : 'expected', differingFields: ['<case>'] }];
    const differingFields = [];
    for (const field of Object.keys(before)) {
      if (field === 'discoveryStages') {
        for (const stage of Object.keys(before.discoveryStages)) {
          if (JSON.stringify(before.discoveryStages[stage]) !== JSON.stringify(after.discoveryStages[stage])) {
            differingFields.push('discoveryStages.' + stage);
          }
        }
      } else if (JSON.stringify(before[field]) !== JSON.stringify(after[field])) {
        differingFields.push(field);
      }
    }
    return differingFields.length ? [{ key, differingFields }] : [];
  });
}

function benchmarkResultDigest(results) {
  return crypto.createHash('sha256').update(JSON.stringify(benchmarkResultEntries(results))).digest('hex');
}

module.exports = { benchmarkResultProjection, benchmarkResultEntries, benchmarkResultDifferences, benchmarkResultDigest };
