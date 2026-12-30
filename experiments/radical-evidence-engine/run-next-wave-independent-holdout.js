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
  // Positive control: this exact problem produced a directly relevant baseline
  // program lead in the previous 12-case acquisition holdout.
  { problem: 'reduce intimate partner violence', geography: 'Ontario, Canada',
    mechanisms: ['early intervention', 'safe housing'],
    controlledTerms: ['family violence prevention', 'partner assault response'],
    jurisdictionTerms: { default: ['intimate partner violence programs', 'family violence prevention'] },
    expectedBaselineCandidateNames: ['Family Violence Prevention Investment: Currently funded projects'],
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

function evaluatePositiveControl(report) {
  if (!report || report.caseType !== 'positive-control') return { passed: false, reason: 'positive-control-report-required' };
  const baseline = (report.arms || []).find(arm => arm.id === 'baseline');
  if (!baseline) return { passed: false, reason: 'baseline-arm-missing' };
  if (baseline.status === 'provider-failed' || baseline.status === 'planned-not-executed') {
    return { passed: false, reason: 'baseline-provider-unavailable', baselineStatus: baseline.status };
  }
  if (!(Number(report.baselineCandidateCount) > 0)) {
    return { passed: false, reason: 'baseline-produced-no-candidates', baselineStatus: baseline.status };
  }
  const normalizeCandidateName = value => String(value || '').normalize('NFKC').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\\s+/g, ' ').trim();
  const expected = (report.expectedBaselineCandidateNames || []).map(normalizeCandidateName);
  const observed = (baseline.candidateNames || []).map(normalizeCandidateName);
  if (expected.length && !expected.some(name => observed.includes(name))) {
    return { passed: false, reason: 'expected-baseline-anchor-not-found', baselineStatus: baseline.status, expectedBaselineCandidateNames: expected, observedBaselineCandidateNames: observed };
  }
  return { passed: true, reason: expected.length ? 'expected-baseline-anchor-found' : 'baseline-produced-candidates', baselineStatus: baseline.status };
}

function summarizeHoldout(reports) {
  const independent = reports.filter(report => report.caseType === 'independent-holdout');
  const controls = reports.filter(report => report.caseType === 'positive-control');
  const controlResults = controls.map(report => ({ problem: report.problem, ...evaluatePositiveControl(report) }));
  const sum = (items, getter) => items.reduce((total, item) => total + Number(getter(item) || 0), 0);
  const streamIds = [...new Set(reports.flatMap(report => report.arms.map(arm => arm.id)))];
  const streamSummary = streamIds.map(id => {
    const rows = independent.flatMap(report => report.arms.filter(arm => arm.id === id));
    return {
      id,
      casesExecuted: rows.length,
      plannedQueries: sum(rows, arm => arm.plannedQueryCount),
      executedQueries: sum(rows, arm => arm.executedQueries),
      failedRequests: sum(rows, arm => arm.failedRequests),
      rateLimitedRequests: sum(rows, arm => arm.rateLimitedRequests),
      candidates: sum(rows, arm => arm.uniqueCandidates),
      incrementalCandidatesVsBaseline: sum(rows, arm => arm.incrementalUniqueCandidates),
      candidateRecordTypeCounts: rows.reduce((counts, arm) => { for (const [type, count] of Object.entries(arm.candidateRecordTypeCounts || {})) counts[type] = (counts[type] || 0) + count; return counts; }, {}),
      actualHttpFailures: sum(rows, arm => arm.actualHttpFailures),
      actualConflictResponses: sum(rows, arm => arm.actualConflictResponses)
    };
  });
  return {
    totalCases: reports.length,
    cases: independent.length,
    independentCases: independent.length,
    positiveControlCases: controls.length,
    positiveControlPassed: controls.length > 0 && controlResults.every(item => item.passed),
    positiveControlResults: controlResults,
    sourceIds: SOURCE_IDS,
    maxQueriesPerSourcePerArm: Math.max(...reports.map(report => report.maxQueriesPerSourcePerArm)),
    totalPlannedQueries: sum(reports, report => report.arms.reduce((n, arm) => n + arm.plannedQueryCount * (arm.id === 'citation-chain' ? 1 : SOURCE_IDS.length), 0)),
    totalExecutedQueries: sum(reports, report => report.arms.reduce((n, arm) => n + arm.executedQueries, 0)),
    totalFailedRequests: sum(reports, report => report.arms.reduce((n, arm) => n + arm.failedRequests, 0)),
    totalRateLimitedRequests: sum(reports, report => report.arms.reduce((n, arm) => n + arm.rateLimitedRequests, 0)),
    totalCooldownSuppressedQueries: sum(reports, report => report.arms.reduce((n, arm) => n + arm.cooldownSuppressedQueries, 0)),
    totalActualHttpFailures: sum(reports, report => report.arms.reduce((n, arm) => n + arm.actualHttpFailures, 0)),
    totalActualRateLimitedResponses: sum(reports, report => report.arms.reduce((n, arm) => n + arm.actualRateLimitedResponses, 0)),
    totalActualGatewayResponses: sum(reports, report => report.arms.reduce((n, arm) => n + arm.actualGatewayResponses, 0)),
    totalActualConflictResponses: sum(reports, report => report.arms.reduce((n, arm) => n + arm.actualConflictResponses, 0)),
    casesWithIncrementalCandidates: independent.filter(report => report.combinedIncrementalUniqueCandidates > 0).length,
    incrementalUniqueCandidates: sum(independent, report => report.combinedIncrementalUniqueCandidates),
    duplicateAppearances: sum(independent, report => report.duplicateAppearances),
    armIds: streamIds,
    streamSummary,
    citationChainCasesWithSeeds: independent.filter(report => report.citationChainSeedCount > 0).length,
    citationChainCasesWithAutomaticSeedSearch: independent.filter(report => report.arms.some(arm => arm.id === 'citation-chain' && arm.seedSearchStatus && arm.seedSearchStatus !== 'disabled')).length,
    citationChainCasesWithRelevantSeeds: independent.filter(report => report.arms.some(arm => arm.id === 'citation-chain' && arm.seedCount > 0)).length,
    citationChainCasesWithReferences: independent.filter(report => report.citationChainReferenceCount > 0).length,
    citationChainSeedRequests: sum(independent, report => report.citationChainSeedCount),
    citationChainSeedSearchRequests: sum(independent, report => report.citationChainSeedSearchRequestCount),
    citationChainReferencesRetrieved: sum(independent, report => report.citationChainReferenceCount),
    citationChainFailedRequests: sum(independent, report => report.citationChainFailedRequests),
    independentlyVerifiedClaims: 0,
    interpretation: 'Independent acquisition yield excludes the positive control. All candidates remain discovery leads, not verified evidence or causal claims.'
  };
}

function armSummary(arm, baselineNames) {
  const names = [...new Set((arm.candidates || []).map(candidate =>
    String(candidate.canonicalName || candidate.name || '').trim().toLowerCase()).filter(Boolean))];
  const incremental = names.filter(name => !baselineNames.has(name));
  return {
    id: arm.id, status: arm.status,
    candidateNames: (arm.candidates || []).map(candidate => String(candidate.canonicalName || candidate.name || '').trim()).filter(Boolean),
    plannedQueries: arm.plannedQueries || [],
    plannedQueryCount: arm.plannedQueryCount, executedQueries: arm.executedQueryCount,
    sourceDiagnostics: arm.sourceDiagnostics || [],
    candidateRecordTypeCounts: arm.candidateRecordTypeCounts || {},
    seedCount: arm.seedCount || 0,
    seedSearchStatus: arm.seedSearchStatus || null,
    seedSearchResultCount: arm.seedSearchResultCount || 0,
    seedSearch: arm.seedSearch || null,
    seedSearchFailure: arm.seedSearchFailure || null,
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
      expectedBaselineCandidateNames: scenario.expectedBaselineCandidateNames || [],
      maxQueriesPerSourcePerArm: scenario.maxQueries || MAX_QUERIES,
      baselineCandidateCount: baselineNames.size, arms,
      combinedUniqueCandidates: tournament.combinedUniqueCandidates,
      combinedIncrementalUniqueCandidates: tournament.combinedIncrementalUniqueCandidates,
      duplicateAppearances: tournament.duplicateAppearances,
      citationChainStatus: tournament.arms.find(arm => arm.id === 'citation-chain')?.status || 'missing',
      citationChainSeedCount: tournament.arms.find(arm => arm.id === 'citation-chain')?.seedCount || 0,
      citationChainReferenceCount: tournament.arms.find(arm => arm.id === 'citation-chain')?.referenceCount || 0,
      citationChainSeedSearchStatus: tournament.arms.find(arm => arm.id === 'citation-chain')?.seedSearchStatus || null,
      citationChainSeedSearchResultCount: tournament.arms.find(arm => arm.id === 'citation-chain')?.seedSearchResultCount || 0,
      citationChainSeedSearchRequestCount: tournament.arms.find(arm => arm.id === 'citation-chain')?.seedSearch?.requestCount || 0,
      citationChainFailedRequests: tournament.arms.find(arm => arm.id === 'citation-chain')?.failedRequests || 0
    };
    reports.push(report);
    persistHoldoutCheckpoint(reports, false);
    console.log('NEXT_WAVE_HOLDOUT_CASE ' + JSON.stringify(report));
  }
  const summary = summarizeHoldout(reports);
  const output = {
    schemaVersion: 'vidik.next-wave-independent-holdout.v1',
    generatedAt: new Date().toISOString(), summary, reports
  };
  persistHoldoutCheckpoint(reports, true, summary);
  console.log('NEXT_WAVE_HOLDOUT_SUMMARY ' + JSON.stringify(summary));
  if (!summary.positiveControlPassed) throw new Error('next-wave-positive-control-failed: ' + JSON.stringify(summary.positiveControlResults));
}

if (require.main === module) {
  main().catch(error => {
    console.error('NEXT_WAVE_HOLDOUT_FAILED', error);
    process.exitCode = 1;
  });
}

module.exports = { evaluatePositiveControl, summarizeHoldout, armSummary };
