'use strict';

const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');

async function main() {
  const problem = 'increase employee training completion';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('live-diagnostic-timeout')), 4 * 60 * 1000);
  try {
    const result = await discoverSourceDrivenInterventions({
      problem,
      jurisdiction: 'US',
      workspace: 'business',
      rows: 5,
      signal: controller.signal
    });
    const sources = (result.sourceSearches || []).map(source => ({
      sourceId: source.sourceId,
      status: source.status,
      queriesAttempted: source.queriesAttempted,
      candidatesReturned: source.candidatesReturned,
      failedQueryCount: source.failedQueryCount,
      usableQueryCount: source.usableQueryCount,
      failureClasses: source.failureClasses || [],
      failureStages: source.failureStages || {},
      missingFamilies: source.missingFamilies || [],
      attempts: (source.attempts || []).map(attempt => ({
        queryLayer: attempt.queryLayer || null,
        status: attempt.status,
        failureClass: attempt.failureClass || null,
        failureStage: attempt.failureStage || null,
        failureReason: attempt.failureReason || null,
        candidatesReturned: attempt.candidatesReturned || 0
      }))
    }));
    console.log(JSON.stringify({
      diagnostic: 'live-single-case-discovery',
      problem,
      jurisdiction: 'US',
      workspace: 'business',
      candidateCount: result.candidates?.length || 0,
      candidates: (result.candidates || []).slice(0, 15).map(candidate => ({
        name: candidate.name,
        source: candidate.discovery?.source || null,
        family: candidate.interventionFamily || []
      })),
      expectedFamilies: result.interventionUniverse?.expectedInterventionFamilies || [],
      missingFamilies: result.interventionUniverse?.missingInterventionFamilies || [],
      sources
    }, null, 2));
  } finally {
    clearTimeout(timeout);
  }
}

main().catch(error => {
  console.error(JSON.stringify({
    diagnostic: 'live-single-case-discovery',
    status: 'error',
    error: error?.message || String(error)
  }));
  process.exitCode = 1;
});
