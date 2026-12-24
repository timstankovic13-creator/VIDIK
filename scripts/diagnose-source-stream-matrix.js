'use strict';

const {
  discoverSourceDrivenInterventions,
  taxonomyTerms,
  isActionableInterventionTitle,
  interventionMatchesProblem,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');
const { SOURCE_REGISTRY } = require('../js/source-registry');

const CASES = [
  { id: 'stream-au-apprenticeship', workspace: 'business', jurisdiction: 'AU', problem: 'increase apprenticeship completion' },
  { id: 'stream-sa-stormwater', workspace: 'municipal', jurisdiction: 'SA', problem: 'reduce stormwater flooding' },
  { id: 'stream-vic-pedestrian-safety', workspace: 'municipal', jurisdiction: 'VIC', problem: 'reduce pedestrian injuries' },
  { id: 'stream-nz-housing', workspace: 'municipal', jurisdiction: 'NZ', problem: 'improve housing affordability' },
  { id: 'stream-ie-emergency-care', workspace: 'municipal', jurisdiction: 'IE', problem: 'reduce emergency department overcrowding' },
  { id: 'stream-us-coastal-flood', workspace: 'municipal', jurisdiction: 'US', problem: 'reduce coastal flood damage' }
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
  const sourceStreamSummary = new Map();
  for (const result of results) {
    for (const source of result.sources || []) {
      const summary = sourceStreamSummary.get(source.sourceId) || {
        sourceId: source.sourceId, calls: 0, statuses: {}, queriesAttempted: 0,
        candidatesReturned: 0, failedQueryCount: 0, failureClasses: {}
      };
      summary.calls += 1;
      summary.statuses[source.status || 'unknown'] = (summary.statuses[source.status || 'unknown'] || 0) + 1;
      summary.queriesAttempted += Number(source.queriesAttempted || 0);
      summary.candidatesReturned += Number(source.candidatesReturned || 0);
      summary.failedQueryCount += Number(source.failedQueryCount || 0);
      for (const [failureClass, count] of Object.entries(source.failureClasses || {})) {
        summary.failureClasses[failureClass] = (summary.failureClasses[failureClass] || 0) + Number(count || 0);
      }
      sourceStreamSummary.set(source.sourceId, summary);
    }
  }
  const strongCount = results.filter(result => result.grade === 'STRONG').length;
  if (results.some(result => result.grade === 'DIAGNOSTIC-ERROR' || !(result.sources || []).length)) process.exitCode = 1;
  console.log(JSON.stringify({
    diagnostic: 'cross-jurisdiction-source-stream-matrix',
    certification: false,
    casesRun: results.length,
    strongCount,
    sourceStreamSummary: [...sourceStreamSummary.values()].sort((a, b) => a.sourceId.localeCompare(b.sourceId)),
    registeredSourceInventory: {
      enabled: SOURCE_REGISTRY.filter(source => source.enabled !== false).map(source => source.sourceId),
      disabled: SOURCE_REGISTRY.filter(source => source.enabled === false).map(source => ({
        sourceId: source.sourceId, reason: source.disabledReason || 'disabled-by-policy'
      }))
    },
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
    diagnostic: 'cross-jurisdiction-source-stream-matrix',
    status: 'error',
    error: error?.message || String(error)
  }));
  process.exitCode = 1;
});
