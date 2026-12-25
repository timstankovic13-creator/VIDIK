'use strict';

const { buildNextWaveDiscoveryPlans } = require('./next-wave-discovery-streams');
const { discoverSourceDrivenInterventions } = require('../../js/source-driven-intervention-discovery');

function stableName(candidate) {
  return String(candidate.canonicalName || candidate.name || '').trim().toLowerCase();
}

async function runNextWaveDiscoveryTournament({
  problem, geography, jurisdiction = 'CA', workspace = 'municipal',
  mechanisms = [], controlledTerms = [], jurisdictionTerms = {},
  citedWorkIds = [], sources, fetchImpl, maxQueries = 2,
  discoverImpl = discoverSourceDrivenInterventions
} = {}) {
  if (!Array.isArray(sources) || !sources.length || typeof fetchImpl !== 'function') {
    throw new Error('next-wave-sources-and-fetch-required');
  }
  const plans = buildNextWaveDiscoveryPlans({
    problem, geography, mechanisms, controlledTerms, jurisdictionTerms, citedWorkIds, maxQueries
  });
  const arms = [];
  for (const plan of plans) {
    // Citation expansion needs a provider-native cited-by/references endpoint.
    // Do not send pseudo-query syntax through catalogue search adapters.
    if (plan.id === 'citation-chain') {
      arms.push({
        id: plan.id, status: plan.queries.length ? 'blocked-no-citation-adapter' : 'no-seed-works',
        plannedQueries: plan.queries.map(item => item.query),
        plannedQueryCount: plan.queries.length, executedQueryCount: 0,
        seedCount: plan.queries.reduce((n, item) => n + item.seedIds.length, 0),
        candidates: [], uniqueCandidates: 0, families: [], failedRequests: 0
      });
      continue;
    }
    if (!plan.queries.length) {
      arms.push({
        id: plan.id, status: 'no-plan-inputs',
        plannedQueries: [], plannedQueryCount: 0, executedQueryCount: 0,
        candidates: [], uniqueCandidates: 0, families: [], failedRequests: 0
      });
      continue;
    }
    const armSources = sources.map(source => ({ ...source, queryLimit: maxQueries }));
    const discovery = await discoverImpl({
      problem, jurisdiction, workspace, sources: armSources, fetchImpl,
      queryPlanOverride: plan.queries.map(item => ({
        query: item.query, queryLayer: item.queryLayer,
        rationale: item.rationale, requiresSeed: item.requiresSeed
      })),
      disableAutomaticExpansions: true, exhaustQueryPlan: true
    });
    const attempts = (discovery.sourceSearches || []).flatMap(source => source.attempts || []);
    const candidates = discovery.candidates || [];
    const families = [...new Set(candidates.flatMap(candidate => candidate.interventionFamily || []))].sort();
    const failedRequests = attempts.filter(item => item.status === 'search-failed').length;
    arms.push({
      id: plan.id,
      status: failedRequests === attempts.length && attempts.length ? 'provider-failed'
        : candidates.length ? 'completed-with-candidates'
        : attempts.length ? 'executed-empty' : 'planned-not-executed',
      plannedQueries: plan.queries.map(item => item.query),
      plannedQueryCount: plan.queries.length,
      executedQueryCount: attempts.length,
      failedRequests,
      rateLimitedRequests: attempts.filter(item => item.failureClass === 'rate-limited').length,
      sourceDiagnostics: (discovery.sourceSearches || []).map(source => ({
        sourceId: source.sourceId, requests: source.queriesAttempted,
        failures: source.failedQueryCount, status: source.status,
        failureClasses: source.failureClasses || {}
      })),
      candidates: candidates.map(candidate => ({
        id: candidate.id, name: candidate.name, canonicalName: candidate.canonicalName || candidate.name,
        family: candidate.interventionFamily || [],
        source: candidate.discovery?.source || null,
        url: candidate.discovery?.externalId || candidate.discovery?.provenance?.[0]?.url || null
      })),
      uniqueCandidates: candidates.length, families
    });
  }
  const baseline = new Set();
  const allNames = new Map();
  for (const arm of arms) {
    for (const candidate of arm.candidates) {
      const name = stableName(candidate);
      if (!name) continue;
      if (!allNames.has(name)) allNames.set(name, new Set());
      allNames.get(name).add(arm.id);
    }
    if (arm.id === 'baseline') for (const candidate of arm.candidates) baseline.add(stableName(candidate));
  }
  const combinedUniqueCandidates = allNames.size;
  const duplicateAppearances = arms.reduce((n, arm) => n + arm.candidates.length, 0) - combinedUniqueCandidates;
  return {
    schemaVersion: 'vidik.next-wave-discovery-tournament.v1',
    problem, geography, jurisdiction, maxQueries,
    plans: plans.map(plan => ({ id: plan.id, plannedQueryCount: plan.queries.length })),
    arms,
    combinedUniqueCandidates,
    duplicateAppearances,
    combinedIncrementalUniqueCandidates: [...allNames.keys()].filter(name => !baseline.has(name)).length,
    rankingBasis: 'descriptive acquisition yield only; catalogue leads are not verified causal evidence'
  };
}

module.exports = { runNextWaveDiscoveryTournament };
