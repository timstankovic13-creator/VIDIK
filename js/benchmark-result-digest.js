'use strict';

const crypto = require('node:crypto');

function benchmarkResultEntries(results) {
  const canonical = results.map(result => ({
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
  }));
  return canonical.map(entry => ({
    key: [entry.workspace, entry.jurisdiction, entry.problem].join('|'),
    sha256: crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex')
  }));
}

function benchmarkResultDigest(results) {
  return crypto.createHash('sha256').update(JSON.stringify(benchmarkResultEntries(results))).digest('hex');
}


module.exports = { benchmarkResultEntries, benchmarkResultDigest };
