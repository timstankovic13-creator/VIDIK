'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../../js/source-registry');
const { runRetrievalTournament } = require('./pipeline');
const { compareCombinedStreams } = require('./combined-stream-evaluation');

// Independent holdout: none of these prompts appear in the four-case strategy-tuning sample.
const CASES = [
  { problem: 'reduce opioid overdose deaths', geography: 'Ottawa, Canada', mechanisms: ['overdose prevention', 'treatment access'] },
  { problem: 'reduce fatal road collisions', geography: 'Ontario, Canada', mechanisms: ['speed management', 'road design'] },
  { problem: 'improve youth employment', geography: 'Ontario, Canada', mechanisms: ['skills training', 'employer incentives'] },
  { problem: 'reduce urban flood damage', geography: 'Ottawa, Canada', mechanisms: ['stormwater capacity', 'floodplain management'] },
  { problem: 'improve public transit reliability', geography: 'Ottawa, Canada', mechanisms: ['service frequency', 'fleet maintenance'] },
  { problem: 'reduce household food insecurity', geography: 'Ontario, Canada', mechanisms: ['income supports', 'food access'] },
  { problem: 'reduce intimate partner violence', geography: 'Ontario, Canada', mechanisms: ['early intervention', 'safe housing'] },
  { problem: 'improve school attendance', geography: 'Ontario, Canada', mechanisms: ['family supports', 'student engagement'] },
  { problem: 'reduce wildfire risk near communities', geography: 'Ontario, Canada', mechanisms: ['fuel management', 'community preparedness'] },
  { problem: 'improve municipal drinking water quality', geography: 'Ontario, Canada', mechanisms: ['source protection', 'water treatment'] },
  { problem: 'reduce social isolation among seniors', geography: 'Ottawa, Canada', mechanisms: ['community connection', 'transport access'] },
  { problem: 'reduce repeat offending after release', geography: 'Ontario, Canada', mechanisms: ['housing stability', 'employment support'] }
];


function persistCheckpoint(reports, complete = false, summary = null) {
  const directory = path.join(process.cwd(), 'artifacts');
  fs.mkdirSync(directory, { recursive: true });
  const output = {
    schemaVersion: 'vidik.independent-acquisition-holdout.v1',
    status: complete ? 'complete' : 'partial',
    generatedAt: new Date().toISOString(),
    sourceIds: ['ca-program-discovery', 'ca-ontario-program-discovery'],
    queryBudgetPerSourcePerArm: 2,
    armsPerCase: 6,
    progress: { completedCases: reports.length, expectedCases: CASES.length },
    ...(summary ? { summary } : {}),
    reports
  };
  const destination = path.join(directory, 'independent-acquisition-holdout.json');
  const temporary = destination + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(output, null, 2));
  fs.renameSync(temporary, destination);
}

async function main() {
  const sourceIds = ['ca-program-discovery', 'ca-ontario-program-discovery'];
  const sources = sourceIds.map(id => SOURCE_REGISTRY.find(source => source.sourceId === id)).filter(Boolean);
  if (sources.length !== sourceIds.length) throw new Error('holdout-source-registry-entry-missing');

  const reports = [];
  for (let index = 0; index < CASES.length; index += 1) {
    const scenario = CASES[index];
    const report = await runRetrievalTournament({
      ...scenario, jurisdiction: 'CA', workspace: 'municipal',
      sources, fetchImpl: globalThis.fetch, queriesPerSource: 2
    });
    const comparison = compareCombinedStreams(report.arms);
    reports.push({
      index: index + 1,
      problem: report.problem,
      geography: report.geography,
      arms: report.arms,
      paperVocabulary: report.paperVocabulary,
      comparison,
      graph: {
        nodes: report.graph.nodes.length,
        edges: report.graph.edges.length,
        failures: report.graph.failures
      },
      evidenceAtoms: report.evidenceAtoms,
      verificationSummary: report.verificationSummary
    });
    persistCheckpoint(reports, false);
    console.log('INDEPENDENT_HOLDOUT_CASE ' + JSON.stringify({
      index: index + 1,
      problem: report.problem,
      arms: report.arms.map(arm => ({
        id: arm.id, requests: arm.requestCount, failures: arm.failedRequests,
        candidates: arm.uniqueCandidates, relevanceAcceptanceProxy: arm.relevanceAcceptanceProxy,
        familyCoverageRatio: arm.familyCoverageRatio, missingFamilies: arm.missingFamilies
      })),
      paperVocabulary: { discoveredTerms: report.paperVocabulary.discoveredTerms.length, requests: report.paperVocabulary.requests, error: report.paperVocabulary.error || null },
      combined: {
        incrementalUniqueCandidates: comparison.combined.incrementalUniqueCandidates,
        duplicateCandidateCount: comparison.combined.duplicateCandidateCount,
        failedRequests: comparison.combined.failedRequests,
        requests: comparison.combined.requests,
        missingFamilies: comparison.combined.missingFamilies
      }
    }));
  }

  const summary = {
    cases: reports.length,
    totalRequests: reports.reduce((n, item) => n + item.comparison.combined.requests, 0),
    totalFailedRequests: reports.reduce((n, item) => n + item.comparison.combined.failedRequests, 0),
    casesWithIncrementalDiscovery: reports.filter(item => item.comparison.combined.incrementalUniqueCandidates > 0).length,
    semanticVocabularyCasesWithIncrementalDiscovery: reports.filter(item => (item.arms.find(arm => arm.id === 'semantic-vocabulary')?.uniqueVsBaseline || 0) > 0).length,
    semanticVocabularyIncrementalUniqueCandidates: reports.reduce((n, item) => n + Number(item.arms.find(arm => arm.id === 'semantic-vocabulary')?.uniqueVsBaseline || 0), 0),
    paperCasesWithDiscoveredTerms: reports.filter(item => (item.paperVocabulary?.discoveredTerms || []).length > 0).length,
    paperTermsDiscovered: reports.reduce((n, item) => n + (item.paperVocabulary?.discoveredTerms || []).length, 0),
    paperSearchRequests: reports.reduce((n, item) => n + Number(item.paperVocabulary?.requests || 0), 0),
    paperSearchFailures: reports.filter(item => Boolean(item.paperVocabulary?.error)).length,
    paperDerivedIncrementalUniqueCandidates: reports.reduce((n, item) => n + Number(item.arms.find(arm => arm.id === 'paper-derived-vocabulary')?.uniqueVsBaseline || 0), 0),
    incrementalUniqueCandidates: reports.reduce((n, item) => n + item.comparison.combined.incrementalUniqueCandidates, 0),
    duplicateCandidateAppearances: reports.reduce((n, item) => n + item.comparison.combined.duplicateCandidateCount, 0),
    independentlyVerifiedClaims: reports.reduce((n, item) => n + Number(item.verificationSummary.independentlyVerified || 0), 0),
    evidenceAtomsAwaitingVerification: reports.reduce((n, item) => n + Number(item.verificationSummary.awaitingIndependentVerification || 0), 0),
    discoveryLeadsAwaitingEvidence: reports.reduce((n, item) => n + Number(item.verificationSummary.discoveryLeads || 0), 0),
    measuredEvidenceAtoms: reports.reduce((n, item) => n + Number(item.verificationSummary.measuredEvidenceAtoms || 0), 0),
    sourceFailures: Object.fromEntries(sourceIds.map(sourceId => [sourceId,
      reports.reduce((n, item) => n + item.arms.reduce((m, arm) =>
        m + arm.sourceDiagnostics.filter(source => source.sourceId === sourceId).reduce((k, source) => k + Number(source.failures || 0), 0), 0), 0)
    ]))
  };
  const output = {
    schemaVersion: 'vidik.independent-acquisition-holdout.v1',
    generatedAt: new Date().toISOString(),
    sourceIds,
    queryBudgetPerSourcePerArm: 2,
    armsPerCase: 6,
    plannedSearchRequests: CASES.length * 6 * sourceIds.length * 2,
    plannedPaperSearchRequests: CASES.length * 2,
    summary,
    reports
  };
  persistCheckpoint(reports, true, summary);
  console.log('INDEPENDENT_HOLDOUT_SUMMARY ' + JSON.stringify(summary));
}

main().catch(error => {
  console.error('INDEPENDENT_HOLDOUT_FAILED', error);
  process.exitCode = 1;
});
