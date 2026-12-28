'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../../js/source-registry');
const { runRetrievalTournament } = require('./pipeline');
const { compareCombinedStreams } = require('./combined-stream-evaluation');

const CASES = [
  { problem: 'reduce violent crime', geography: 'Ottawa, Canada', mechanisms: ['retaliation risk', 'youth opportunity'] },
  { problem: 'reduce pedestrian injuries', geography: 'Ottawa, Canada', mechanisms: ['vehicle speed', 'intersection conflict'] },
  { problem: 'reduce homelessness', geography: 'Ontario, Canada', mechanisms: ['housing instability', 'income insecurity'] },
  { problem: 'reduce emergency department overcrowding', geography: 'Ontario, Canada', mechanisms: ['avoidable emergency visits', 'care navigation'] }
];
async function main() {
  const sourceIds = ['ca-program-discovery', 'ca-ontario-program-discovery'];
  const sources = sourceIds.map(id => SOURCE_REGISTRY.find(source => source.sourceId === id)).filter(Boolean);
  if (sources.length !== sourceIds.length) throw new Error('live-tournament-source-registry-entry-missing');
  const reports = [];
  for (const scenario of CASES) {
    const report = await runRetrievalTournament({
      ...scenario, jurisdiction: 'CA', workspace: 'municipal',
      sources, fetchImpl: globalThis.fetch, queriesPerSource: 2
    });
    reports.push(report);
    console.log('LIVE_RETRIEVAL_TOURNAMENT_CASE ' + JSON.stringify({
      problem: report.problem, ranking: report.ranking,
      graph: { nodes: report.graph.nodes.length, edges: report.graph.edges.length, failures: report.graph.failures.length },
      evidenceAtoms: report.evidenceAtoms.length, claimsAwaitingVerification: report.verificationSummary.awaitingIndependentVerification,
      arms: report.arms.map(arm => ({
        id: arm.id, requests: arm.requestCount, failures: arm.failedRequests,
        records: arm.recordsConsidered, candidates: arm.uniqueCandidates,
        families: arm.families, familyCoverage: arm.familyCoverageRatio, relevanceProxy: arm.relevanceAcceptanceProxy, novel: arm.uniqueVsBaseline
      }))
    }));
  }
  const combinedComparisons = reports.map(report => ({
    problem: report.problem,
    comparison: compareCombinedStreams(report.arms)
  }));
  for (const item of combinedComparisons) {
    console.log('COMBINED_STREAM_COMPARISON ' + JSON.stringify({ problem: item.problem, ...item.comparison }));
  }
  const output = { schemaVersion: 'vidik.live-retrieval-tournament.v2', generatedAt: new Date().toISOString(), reports, combinedComparisons };
  fs.mkdirSync(path.join(process.cwd(), 'artifacts'), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), 'artifacts', 'live-retrieval-tournament.json'), JSON.stringify(output, null, 2));
  const totals = {};
  for (const report of reports) for (const arm of report.arms) {
    const row = totals[arm.id] || (totals[arm.id] = { requests: 0, failures: 0, candidates: 0, familyHits: 0, novel: 0 });
    row.requests += arm.requestCount; row.failures += arm.failedRequests;
    row.candidates += arm.uniqueCandidates; row.familyHits += arm.familyCount; row.novel += arm.uniqueVsBaseline;
  }
  console.log('LIVE_RETRIEVAL_TOURNAMENT_TOTALS ' + JSON.stringify(totals));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
