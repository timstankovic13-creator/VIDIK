'use strict';

const {
  discoverSourceDrivenInterventions,
  taxonomyTerms,
  isActionableInterventionTitle,
  interventionMatchesProblem,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');

const CASES = [
  { id: 'baseline-homelessness', workspace: 'municipal', jurisdiction: 'CA', problem: 'reduce homelessness' },
  { id: 'baseline-energy-burden', workspace: 'municipal', jurisdiction: 'CA', problem: 'reduce residential energy burden' },
  { id: 'baseline-air-pollution', workspace: 'municipal', jurisdiction: 'UK', problem: 'reduce air pollution' },
  { id: 'baseline-cybersecurity', workspace: 'enterprise', jurisdiction: 'US', problem: 'reduce cybersecurity incident risk' },
  { id: 'baseline-employee-training', workspace: 'business', jurisdiction: 'US', problem: 'increase employee training completion' }
];

function gradeCase(problem, workspace, candidates) {
  const relevant = candidates.filter(candidate => interventionMatchesProblem(problem, candidate, workspace));
  const actionable = candidates.filter(candidate => isActionableInterventionTitle(candidate.name, candidate.discoveryText));
  const expectedTerms = taxonomyTerms(problem, workspace).map(term => term.toLowerCase());
  const expectedClassHits = candidates.filter(candidate =>
    expectedTerms.some(term => String(candidate.name + ' ' + candidate.discoveryText).toLowerCase().includes(term))
  ).length;
  const families = new Set(candidates.flatMap(candidate => candidate.interventionFamily || []));
  const expected = expectedInterventionFamilies(problem, workspace);
  const expectedFamilyHits = expected.filter(family => families.has(family));
  const relevanceRatio = candidates.length ? relevant.length / candidates.length : 0;
  const grade = candidates.length > 0
    && actionable.length === candidates.length
    && relevanceRatio >= 0.5
    && expectedClassHits > 0
    && families.size >= 2
    ? 'STRONG'
    : (candidates.length > 0 && relevant.length > 0 ? 'USEFUL-INCOMPLETE' : 'BLOCKED');
  return {
    grade,
    candidateCount: candidates.length,
    actionableCount: actionable.length,
    relevantCount: relevant.length,
    relevanceRatio: Number(relevanceRatio.toFixed(2)),
    expectedClassHits,
    expectedFamilyHits: expectedFamilyHits.length,
    expectedFamilyCoverage: expected.length ? Number((expectedFamilyHits.length / expected.length).toFixed(2)) : 1,
    interventionFamilies: [...families]
  };
}

async function main() {
  const results = [];
  for (const item of CASES) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('case-diagnostic-timeout')), 4 * 60 * 1000);
    try {
      const result = await discoverSourceDrivenInterventions({
        problem: item.problem,
        jurisdiction: item.jurisdiction,
        workspace: item.workspace,
        rows: 5,
        signal: controller.signal
      });
      const candidates = result.candidates || [];
      results.push({
        ...item,
        ...gradeCase(item.problem, item.workspace, candidates),
        candidates: candidates.slice(0, 8).map(candidate => ({
          name: candidate.name,
          source: candidate.discovery?.source || null,
          family: candidate.interventionFamily || []
        })),
        expectedFamilies: result.interventionUniverse?.expectedInterventionFamilies || [],
        missingFamilies: result.interventionUniverse?.missingInterventionFamilies || [],
        sources: (result.sourceSearches || []).map(source => ({
          sourceId: source.sourceId,
          sourceType: source.sourceType,
          status: source.status,
          queriesAttempted: source.queriesAttempted,
          candidatesReturned: source.candidatesReturned,
          failedQueryCount: source.failedQueryCount,
          failureClasses: source.failureClasses || {},
          missingFamilies: source.missingFamilies || []
        }))
      });
    } catch (error) {
      results.push({
        ...item,
        grade: 'DIAGNOSTIC-ERROR',
        error: error?.message || String(error)
      });
    } finally {
      clearTimeout(timeout);
    }
  }
  const strongCount = results.filter(result => result.grade === 'STRONG').length;
  if (strongCount !== CASES.length) process.exitCode = 1;
  console.log(JSON.stringify({
    diagnostic: 'targeted-five-case-live-discovery',
    certification: false,
    casesRun: results.length,
    strongCount,
    nonStrongCases: results.filter(result => result.grade !== 'STRONG').map(result => ({
      id: result.id,
      grade: result.grade,
      candidateCount: result.candidateCount || 0,
      missingFamilies: result.missingFamilies || [],
      error: result.error || null
    })),
    results
  }, null, 2));
}

main().catch(error => {
  console.error(JSON.stringify({
    diagnostic: 'targeted-five-case-live-discovery',
    status: 'error',
    error: error?.message || String(error)
  }));
  process.exitCode = 1;
});
