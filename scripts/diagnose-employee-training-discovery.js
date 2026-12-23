'use strict';

const {
  discoverSourceDrivenInterventions,
  taxonomyTerms,
  isActionableInterventionTitle,
  interventionMatchesProblem,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');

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
    const candidates = result.candidates || [];
    const relevant = candidates.filter(candidate => interventionMatchesProblem(problem, candidate, 'business'));
    const actionable = candidates.filter(candidate => isActionableInterventionTitle(candidate.name, candidate.discoveryText));
    const expectedTerms = taxonomyTerms(problem, 'business').map(term => term.toLowerCase());
    const expectedClassHits = candidates.filter(candidate =>
      expectedTerms.some(term => String(candidate.name + ' ' + candidate.discoveryText).toLowerCase().includes(term))
    ).length;
    const families = new Set(candidates.flatMap(candidate => candidate.interventionFamily || []));
    const expected = expectedInterventionFamilies(problem, 'business');
    const expectedFamilyHits = expected.filter(family => families.has(family));
    const relevanceRatio = candidates.length ? relevant.length / candidates.length : 0;
    const grade = candidates.length > 0
      && actionable.length === candidates.length
      && relevanceRatio >= 0.5
      && expectedClassHits > 0
      && families.size >= 2
      ? 'STRONG'
      : (candidates.length > 0 && relevant.length > 0 ? 'USEFUL-INCOMPLETE' : 'BLOCKED');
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
      grade,
      candidateCount: candidates.length,
      actionableCount: actionable.length,
      relevantCount: relevant.length,
      relevanceRatio: Number(relevanceRatio.toFixed(2)),
      expectedClassHits,
      expectedFamilyHits: expectedFamilyHits.length,
      expectedFamilyCoverage: expected.length ? Number((expectedFamilyHits.length / expected.length).toFixed(2)) : 1,
      interventionFamilies: [...families],
      candidates: candidates.slice(0, 15).map(candidate => ({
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
