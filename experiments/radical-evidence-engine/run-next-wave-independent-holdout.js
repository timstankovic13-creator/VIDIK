'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../../js/source-registry');
const { runNextWaveDiscoveryTournament } = require('./next-wave-runner');

// Fresh municipal prompts deliberately separate from the existing 12-case holdout.
// These are acquisition tests only; returned catalogue records remain unverified leads.
const CASES = [
  { problem: 'reduce road salt runoff into freshwater', geography: 'Ottawa, Canada',
    mechanisms: ['salt application optimization', 'runoff capture'],
    controlledTerms: ['road deicing', 'chloride pollution'],
    jurisdictionTerms: { default: ['winter road maintenance', 'salt management'] } },
  { problem: 'reduce construction and demolition waste', geography: 'Ontario, Canada',
    mechanisms: ['material reuse', 'construction waste diversion'],
    controlledTerms: ['construction waste management', 'building material recovery'],
    jurisdictionTerms: { default: ['C and D waste diversion', 'demolition material recovery'] } },
  { problem: 'reduce extreme urban heat exposure', geography: 'Ottawa, Canada',
    mechanisms: ['urban canopy cooling', 'cool roofs and surfaces'],
    controlledTerms: ['urban heat island mitigation', 'heat adaptation'],
    jurisdictionTerms: { default: ['urban forestry', 'heat resilience'] } },
  { problem: 'improve public library access in underserved neighbourhoods', geography: 'Ontario, Canada',
    mechanisms: ['mobile library services', 'extended service access'],
    controlledTerms: ['library outreach services', 'mobile library'],
    jurisdictionTerms: { default: ['community library access', 'library service equity'] } },
  { problem: 'reduce basement flooding from intense rainfall', geography: 'Ottawa, Canada',
    mechanisms: ['foundation drainage protection', 'stormwater retention'],
    controlledTerms: ['basement flood prevention', 'urban stormwater management'],
    jurisdictionTerms: { default: ['backwater valve assistance', 'lot-level stormwater'] } },
  { problem: 'improve employment access for recent immigrants', geography: 'Ontario, Canada',
    mechanisms: ['credential recognition', 'employment bridging'],
    controlledTerms: ['foreign credential recognition', 'employment integration'],
    jurisdictionTerms: { default: ['bridging programs', 'newcomer employment services'] } },
  // Positive control: this exact problem produced candidates in the earlier independent
  // 12-case live holdout. A failure here points to a shared acquisition/extraction issue.
  { problem: 'improve municipal drinking water quality', geography: 'Ontario, Canada',
    mechanisms: ['drinking water treatment', 'source water protection'],
    controlledTerms: ['potable water safety', 'drinking water treatment'],
    jurisdictionTerms: { default: ['municipal water treatment', 'source water protection'] },
    // Verified DOI seed for a peer-reviewed review of source-water quality and treatment costs.
    citedWorkIds: ['10.1016/j.ecolecon.2018.04.014'],
    positiveControl: true }
];

const SOURCE_IDS = ['ca-program-discovery', 'ca-ontario-program-discovery'];
const MAX_QUERIES = 2;


function persistHoldoutCheckpoint(reports, complete = false, summary = null) {
  const directory = path.join(process.cwd(), 'artifacts');
  fs.mkdirSync(directory, { recursive: true });
  const output = {
    schemaVersion: 'vidik.next-wave-independent-holdout.v1',
    status: complete ? 'complete' : 'partial',
    generatedAt: new Date().toISOString(),
    progress: { completedCases: reports.length, expectedCases: CASES.length },
    ...(summary ? { summary } : {}),
    reports
  };
  const destination = path.join(directory, 'next-wave-independent-holdout.json');
  const temporary = destination + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(output, null, 2));
  fs.renameSync(temporary, destination);
}

function armSummary(arm, baselineNames) {
  const names = [...new Set((arm.candidates || []).map(candidate =>
    String(candidate.canonicalName || candidate.name || '').trim().toLowerCase()).filter(Boolean))];
  const incremental = names.filter(name => !baselineNames.has(name));
  return {
    id: arm.id, status: arm.status,
    plannedQueries: arm.plannedQueries || [],
    plannedQueryCount: arm.plannedQueryCount, executedQueries: arm.executedQueryCount,
    sourceDiagnostics: arm.sourceDiagnostics || [],
    transportDiagnostics: (arm.transportDiagnostics || []).slice(0, 8).map(item => ({
      origin: item.origin, pathname: item.pathname, status: item.status,
      contentType: item.contentType, retryAfter: item.retryAfter, requestId: item.requestId,
      elapsedMs: item.elapsedMs, bodyCategory: item.bodyCategory || null,
      transportError: item.transportError || null
    })),
    failedRequests: arm.failedRequests || 0, rateLimitedRequests: arm.rateLimitedRequests || 0,
    cooldownSuppressedQueries: (arm.sourceDiagnostics || []).reduce((count, source) =>
      count + (source.attempts || []).filter(attempt => attempt.failureStage === 'provider-cooldown').length, 0),
    actualHttpFailures: (arm.transportDiagnostics || []).filter(item => Number(item.status) >= 400).length,
    actualRateLimitedResponses: (arm.transportDiagnostics || []).filter(item => Number(item.status) === 429).length,
    actualGatewayResponses: (arm.transportDiagnostics || []).filter(item => [502, 503, 504].includes(Number(item.status))).length,
    actualConflictResponses: (arm.transportDiagnostics || []).filter(item => Number(item.status) === 409).length,
    uniqueCandidates: names.length, incrementalUniqueCandidates: incremental.length,
    families: arm.families || [],
    incrementalCandidateNames: incremental
  };
}

async function main() {
  const sources = SOURCE_IDS.map(id => SOURCE_REGISTRY.find(source => source.sourceId === id)).filter(Boolean);
  if (sources.length !== SOURCE_IDS.length) throw new Error('next-wave-holdout-source-registry-entry-missing');
  const reports = [];
  for (let index = 0; index < CASES.length; index += 1) {
    const scenario = CASES[index];
    const tournament = await runNextWaveDiscoveryTournament({
      ...scenario, jurisdiction: 'CA', workspace: 'municipal',
      sources, fetchImpl: globalThis.fetch, maxQueries: scenario.maxQueries || MAX_QUERIES
    });
    const baseline = tournament.arms.find(arm => arm.id === 'baseline');
    const baselineNames = new Set((baseline?.candidates || []).map(candidate =>
      String(candidate.canonicalName || candidate.name || '').trim().toLowerCase()).filter(Boolean));
    const arms = tournament.arms.map(arm => armSummary(arm, baselineNames));
    const report = {
      index: index + 1, problem: scenario.problem, geography: scenario.geography,
      caseType: scenario.positiveControl ? 'positive-control' : 'independent-holdout',
      maxQueriesPerSourcePerArm: scenario.maxQueries || MAX_QUERIES,
      baselineCandidateCount: baselineNames.size, arms,
      combinedUniqueCandidates: tournament.combinedUniqueCandidates,
      combinedIncrementalUniqueCandidates: tournament.combinedIncrementalUniqueCandidates,
      duplicateAppearances: tournament.duplicateAppearances,
      citationChainStatus: tournament.arms.find(arm => arm.id === 'citation-chain')?.status || 'missing',
      citationChainSeedCount: tournament.arms.find(arm => arm.id === 'citation-chain')?.seedCount || 0,
      citationChainReferenceCount: tournament.arms.find(arm => arm.id === 'citation-chain')?.referenceCount || 0,
      citationChainFailedRequests: tournament.arms.find(arm => arm.id === 'citation-chain')?.failedRequests || 0
    };
    reports.push(report);
    persistHoldoutCheckpoint(reports, false);
    console.log('NEXT_WAVE_HOLDOUT_CASE ' + JSON.stringify(report));
  }
  const armIds = [...new Set(reports.flatMap(report => report.arms.map(arm => arm.id)))];
  const summary = {
    cases: reports.length,
    positiveControlCases: reports.filter(report => report.caseType === 'positive-control').length,
    positiveControlPassed: reports.filter(report => report.caseType === 'positive-control').every(report => report.baselineCandidateCount > 0),
    positiveControlBaselineCandidates: reports.filter(report => report.caseType === 'positive-control').reduce((n, report) => n + report.baselineCandidateCount, 0),
    positiveControlIncrementalCandidates: reports.filter(report => report.caseType === 'positive-control').reduce((n, report) => n + report.combinedIncrementalUniqueCandidates, 0),
    sourceIds: SOURCE_IDS,
    maxQueriesPerSourcePerArm: Math.max(...reports.map(report => report.maxQueriesPerSourcePerArm)),
    totalPlannedQueries: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.plannedQueryCount * (arm.id === 'citation-chain' ? 1 : SOURCE_IDS.length), 0), 0),
    totalExecutedQueries: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.executedQueries, 0), 0),
    totalFailedRequests: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.failedRequests, 0), 0),
    totalRateLimitedRequests: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.rateLimitedRequests, 0), 0),
    totalCooldownSuppressedQueries: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.cooldownSuppressedQueries, 0), 0),
    totalActualHttpFailures: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.actualHttpFailures, 0), 0),
    totalActualRateLimitedResponses: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.actualRateLimitedResponses, 0), 0),
    totalActualGatewayResponses: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.actualGatewayResponses, 0), 0),
    totalActualConflictResponses: reports.reduce((n, report) => n + report.arms.reduce((m, arm) => m + arm.actualConflictResponses, 0), 0),
    casesWithIncrementalCandidates: reports.filter(report => report.combinedIncrementalUniqueCandidates > 0).length,
    incrementalUniqueCandidates: reports.reduce((n, report) => n + report.combinedIncrementalUniqueCandidates, 0),
    duplicateAppearances: reports.reduce((n, report) => n + report.duplicateAppearances, 0),
    armIds,
    citationChainCasesWithSeeds: reports.filter(report => report.citationChainSeedCount > 0).length,
    citationChainCasesWithReferences: reports.filter(report => report.citationChainReferenceCount > 0).length,
    citationChainSeedRequests: reports.reduce((n, report) => n + report.citationChainSeedCount, 0),
    citationChainReferencesRetrieved: reports.reduce((n, report) => n + report.citationChainReferenceCount, 0),
    citationChainFailedRequests: reports.reduce((n, report) => n + report.citationChainFailedRequests, 0),
    independentlyVerifiedClaims: 0,
    interpretation: reports.some(report => report.citationChainStatus === 'completed-with-references')
      ? 'Discovery yield only. Candidates are not verified evidence or causal claims. Citation-chain executed only for seeded cases; cases without DOI seeds remain untested.'
      : 'Discovery yield only. Candidates are not verified evidence or causal claims. Citation-chain had no DOI seeds and is reported as untested.'
  };
  const output = {
    schemaVersion: 'vidik.next-wave-independent-holdout.v1',
    generatedAt: new Date().toISOString(), summary, reports
  };
  persistHoldoutCheckpoint(reports, true, summary);
  console.log('NEXT_WAVE_HOLDOUT_SUMMARY ' + JSON.stringify(summary));
}

main().catch(error => {
  console.error('NEXT_WAVE_HOLDOUT_FAILED', error);
  process.exitCode = 1;
});
