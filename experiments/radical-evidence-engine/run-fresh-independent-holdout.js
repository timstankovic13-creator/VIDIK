'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../../js/source-registry');
const { runNextWaveDiscoveryTournament } = require('./next-wave-runner');
const { armSummary, summarizeHoldout } = require('./run-next-wave-independent-holdout');

const CASES = [
  { problem: 'reduce preventable falls among older adults living independently', geography: 'Ottawa, Canada',
    mechanisms: ['home hazard assessment', 'strength and balance programs'],
    controlledTerms: ['fall prevention interventions', 'ageing in place safety'],
    jurisdictionTerms: { default: ['community fall prevention', 'home safety assessment'] } },
  { problem: 'reduce tenant evictions through early legal support', geography: 'Ontario, Canada',
    mechanisms: ['tenant legal aid', 'early rent arrears support'],
    controlledTerms: ['eviction prevention services', 'housing legal assistance'],
    jurisdictionTerms: { default: ['tenant duty counsel', 'housing stability support'] } },
  { problem: 'improve residential water conservation during drought', geography: 'Ontario, Canada',
    mechanisms: ['leak detection', 'water efficient fixtures'],
    controlledTerms: ['household water conservation', 'demand management'],
    jurisdictionTerms: { default: ['municipal water conservation programs', 'water efficiency rebates'] } },
  { problem: 'expand community dental care for low income adults', geography: 'Ontario, Canada',
    mechanisms: ['mobile dental clinics', 'public dental coverage'],
    controlledTerms: ['community oral health services', 'public dental programs'],
    jurisdictionTerms: { default: ['low income dental care', 'mobile dental services'] } },
  { problem: 'reduce food waste in municipal facilities', geography: 'Ontario, Canada',
    mechanisms: ['food recovery', 'procurement and portion changes'],
    controlledTerms: ['institutional food waste prevention', 'food rescue'],
    jurisdictionTerms: { default: ['municipal food waste diversion', 'surplus food recovery'] } },
  { problem: 'improve accessible transit stops for people with mobility disabilities', geography: 'Ottawa, Canada',
    mechanisms: ['accessible stop design', 'boarding assistance'],
    controlledTerms: ['transit accessibility', 'barrier free bus stops'],
    jurisdictionTerms: { default: ['accessible public transport infrastructure', 'transit stop upgrades'] } },
  { problem: 'reduce heat stress among outdoor workers', geography: 'Ontario, Canada',
    mechanisms: ['work rest schedules', 'cooling and hydration access'],
    controlledTerms: ['occupational heat stress prevention', 'workplace heat exposure'],
    jurisdictionTerms: { default: ['occupational heat protection', 'outdoor worker safety'] } },
  { problem: 'improve early literacy among children entering kindergarten', geography: 'Ontario, Canada',
    mechanisms: ['family literacy programs', 'early childhood education'],
    controlledTerms: ['emergent literacy', 'school readiness literacy'],
    jurisdictionTerms: { default: ['early years literacy supports', 'family literacy services'] } },
  // A known baseline anchor validates that the acquisition path is functioning.
  { problem: 'reduce intimate partner violence', geography: 'Ontario, Canada',
    mechanisms: ['early intervention', 'safe housing'],
    controlledTerms: ['family violence prevention', 'partner assault response'],
    jurisdictionTerms: { default: ['intimate partner violence programs', 'family violence prevention'] },
    expectedBaselineCandidateNames: ['Family Violence Prevention Investment: Currently funded projects'],
    maxQueries: 2, positiveControl: true }
];

const SOURCE_IDS = ['ca-program-discovery', 'ca-ontario-program-discovery'];
const MAX_QUERIES_PER_SOURCE_PER_ARM = 1;

function persistCheckpoint(reports, complete = false, summary = null) {
  const directory = path.join(process.cwd(), 'artifacts');
  fs.mkdirSync(directory, { recursive: true });
  const output = {
    schemaVersion: 'vidik.fresh-independent-holdout.v1',
    status: complete ? 'complete' : 'partial',
    generatedAt: new Date().toISOString(),
    sourceIds: SOURCE_IDS,
    maxQueriesPerSourcePerArm: reports.length ? Math.max(...reports.map(report => report.maxQueriesPerSourcePerArm)) : MAX_QUERIES_PER_SOURCE_PER_ARM,
    progress: { completedCases: reports.length, expectedCases: CASES.length },
    ...(summary ? { summary } : {}),
    reports
  };
  const destination = path.join(directory, 'fresh-independent-holdout.json');
  const temporary = destination + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(output, null, 2));
  fs.renameSync(temporary, destination);
}

async function main() {
  const sources = SOURCE_IDS.map(id => SOURCE_REGISTRY.find(source => source.sourceId === id)).filter(Boolean);
  if (sources.length !== SOURCE_IDS.length) throw new Error('fresh-holdout-source-registry-entry-missing');
  const reports = [];
  for (let index = 0; index < CASES.length; index += 1) {
    const scenario = CASES[index];
    const tournament = await runNextWaveDiscoveryTournament({
      ...scenario, jurisdiction: 'CA', workspace: 'municipal',
      sources, fetchImpl: globalThis.fetch, maxQueries: scenario.maxQueries || MAX_QUERIES_PER_SOURCE_PER_ARM
    });
    const baseline = tournament.arms.find(arm => arm.id === 'baseline');
    const baselineNames = new Set((baseline?.candidates || []).map(candidate =>
      String(candidate.canonicalName || candidate.name || '').trim().toLowerCase()).filter(Boolean));
    const arms = tournament.arms.map(arm => armSummary(arm, baselineNames));
    const report = {
      index: index + 1, problem: scenario.problem, geography: scenario.geography,
      caseType: scenario.positiveControl ? 'positive-control' : 'independent-holdout',
      expectedBaselineCandidateNames: scenario.expectedBaselineCandidateNames || [],
      maxQueriesPerSourcePerArm: scenario.maxQueries || MAX_QUERIES_PER_SOURCE_PER_ARM,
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
    persistCheckpoint(reports, false);
    console.log('FRESH_HOLDOUT_CASE ' + JSON.stringify(report));
  }
  const summary = { ...summarizeHoldout(reports),
    holdoutSet: 'fresh-2026-12-28',
    maxQueriesPerSourcePerArm: Math.max(...reports.map(report => report.maxQueriesPerSourcePerArm)),
    sourcePacingInterpretation: 'One planned query per source per arm for independent cases; the positive control retains two baseline queries. This bounds Ontario request pressure while testing the fresh set.'
  };
  persistCheckpoint(reports, true, summary);
  console.log('FRESH_HOLDOUT_SUMMARY ' + JSON.stringify(summary));
  if (!summary.positiveControlPassed) throw new Error('fresh-holdout-positive-control-failed: ' + JSON.stringify(summary.positiveControlResults));
}

if (require.main === module) {
  main().catch(error => {
    console.error('FRESH_HOLDOUT_FAILED', error);
    process.exitCode = 1;
  });
}

module.exports = { CASES, SOURCE_IDS, MAX_QUERIES_PER_SOURCE_PER_ARM, summarizeHoldout };
