'use strict';

const { compileEvidenceRequirements, buildRetrievalArms, reciprocalRankFusion, scoreArmYield } = require('./strategy-tournament');
const planInterventionFirst = require('./01-intervention-first/planner');
const planMechanisms = require('./02-mechanism-first/planner');
const expandGraph = require('./03-evidence-graph/graph');
const extractAtoms = require('./04-evidence-atoms/extract');
const { compareArms } = require('./05-search-tournament/tournament');
const verifyClaims = require('./06-decision-verification/verify');
const { discoverSourceDrivenInterventions } = require('../../js/source-driven-intervention-discovery');

async function runEvidencePipeline({
  problem, geography, jurisdiction, workspace = 'municipal', mechanisms = [],
  localTerms = [], source, fetchImpl, graphEdges = []
} = {}) {
  if (!source || typeof fetchImpl !== 'function') throw new Error('pipeline-source-and-fetch-required');
  const requirements = compileEvidenceRequirements({ problem, geography, mechanisms });
  const interventionPlan = planInterventionFirst({ problem, geography });
  const mechanismPlan = planMechanisms({ problem, geography, mechanisms });
  const retrievalPlan = buildRetrievalArms({
    problem, geography, mechanisms,
    interventionFamilies: ['direct-service', 'infrastructure', 'regulatory', 'economic-support'],
    localTerms
  });

  // This calls VIDIK's existing production discovery engine through its source-native
  // CKAN adapter. The six experimental stages below analyse its real output; they do
  // not substitute synthetic candidates or claim the planner has fetched each lane.
  const discovery = await discoverSourceDrivenInterventions({
    problem, jurisdiction, workspace, sources: [source], fetchImpl
  });
  const candidates = discovery.candidates || [];
  const seeds = candidates.map(candidate => candidate.id).filter(Boolean);
  const candidateIdsByName = new Map(candidates.map(candidate => [String(candidate.name || '').toLowerCase(), candidate.id]));
  const resolvedGraphEdges = graphEdges.map(edge => ({ ...edge,
    from: edge.from || (edge.fromFirstCandidate ? seeds[0] : candidateIdsByName.get(String(edge.fromName || '').toLowerCase()))
  })).filter(edge => edge.from && edge.to);
  const graph = expandGraph({ seeds, edges: resolvedGraphEdges, maxDepth: 2, maxNodes: 100 });
  const atoms = extractAtoms({
    sourceId: source.sourceId,
    passages: candidates.map(candidate => ({
      text: candidate.discoveryText || candidate.description || candidate.name,
      intervention: candidate.name,
      outcome: null,
      effectEstimate: null,
      locator: candidate.discovery?.provenance?.[0]?.url || source.url
    }))
  });

  const familyArms = [...new Set(candidates.flatMap(candidate => candidate.interventionFamily || []))];
  const rankings = familyArms.map(family => ({
    arm: family,
    results: candidates.filter(candidate => (candidate.interventionFamily || []).includes(family))
      .map(candidate => ({ id: candidate.id }))
  }));
  const fused = reciprocalRankFusion(rankings);
  const scoredArms = compareArms(familyArms.map(family => {
    const retrieved = candidates.filter(candidate => (candidate.interventionFamily || []).includes(family));
    const accepted = retrieved.filter(candidate => candidate.discovery?.leadOnly === true);
    return { id: family, retrieved, accepted, requestCount: 1 };
  }));
  const claims = candidates.map(candidate => ({
    text: 'Intervention lead exists: ' + candidate.name,
    supportingEvidence: atoms.filter(atom => atom.intervention === candidate.name).map(atom => atom.id),
    targetJurisdiction: jurisdiction,
    sourceJurisdictions: [jurisdiction]
  }));
  const verification = verifyClaims({ claims });

  return {
    schemaVersion: 'vidik.radical-evidence-pipeline.v1',
    problem, geography, requirements,
    interventionPlan, mechanismPlan, retrievalPlan,
    discovery,
    graph: { nodes: graph, expandedNodeCount: graph.length },
    evidenceAtoms: atoms,
    tournament: { fused, scoredArms },
    verification,
    quality: {
      candidateCount: candidates.length,
      actionableLeadCount: candidates.filter(candidate => candidate.discovery?.leadOnly === true).length,
      familyCount: familyArms.length,
      evidenceAtomCount: atoms.length,
      verifiedClaims: verification.filter(claim => claim.status === 'verified').length,
      recommendationEligible: discovery.recommendationEligible === true
    }
  };
}


// Runs four genuinely independent query plans through the production source adapters.
// Each arm receives the same source set, query budget, relevance filter and timeout policy.
// Automatic family/literature expansions are disabled so one arm cannot borrow another's work.
async function runRetrievalTournament({
  problem, geography, jurisdiction = 'CA', workspace = 'municipal',
  mechanisms = [], sources, fetchImpl, queriesPerSource = 2
} = {}) {
  if (!Array.isArray(sources) || !sources.length || typeof fetchImpl !== 'function') {
    throw new Error('tournament-sources-and-fetch-required');
  }
  const baseline = require('../../js/source-driven-intervention-discovery').buildDiscoveryQueryPlan;
  const interventionPlan = planInterventionFirst({ problem, geography });
  const mechanismPlan = planMechanisms({ problem, geography, mechanisms });
  const baselinePlan = baseline(problem, workspace, queriesPerSource).slice(0, queriesPerSource);
  const arms = [
    { id: 'baseline', plan: baselinePlan },
    { id: 'intervention-first', plan: interventionPlan.slice(0, queriesPerSource).map(x => ({ query: x.query, queryLayer: 'intervention-first:' + x.sourceType })) },
    { id: 'mechanism-first', plan: mechanismPlan.slice(0, queriesPerSource).map(x => ({ query: x.query, queryLayer: 'mechanism-first:' + x.mechanism })) },
    { id: 'hybrid', plan: [
      ...interventionPlan.slice(0, 1).map(x => ({ query: x.query, queryLayer: 'hybrid:intervention' })),
      ...mechanismPlan.slice(0, Math.max(0, queriesPerSource - 1)).map(x => ({ query: x.query, queryLayer: 'hybrid:mechanism' }))
    ] }
  ];
  const results = [];
  for (const arm of arms) {
    const armSources = sources.map(source => ({ ...source, queryLimit: queriesPerSource }));
    const discovery = await discoverSourceDrivenInterventions({
      problem, jurisdiction, workspace, sources: armSources, fetchImpl,
      queryPlanOverride: arm.plan, disableAutomaticExpansions: true, exhaustQueryPlan: true
    });
    const candidates = discovery.candidates || [];
    const attempts = discovery.sourceSearches.flatMap(source => source.attempts || []);
    const families = [...new Set(candidates.flatMap(candidate => candidate.interventionFamily || []))].sort();
    results.push({
      id: arm.id,
      plannedQueries: arm.plan.map(item => item.query),
      requestCount: attempts.length,
      failedRequests: attempts.filter(item => item.status === 'search-failed').length,
      rateLimitedRequests: attempts.filter(item => item.failureClass === 'rate-limited').length,
      recordsConsidered: attempts.reduce((sum, item) => sum + Number(item.recordsConsidered || 0), 0),
      extractedCandidates: attempts.reduce((sum, item) => sum + Number(item.extractedCandidates || item.candidatesReturned || 0), 0),
      rejectedByRelevance: attempts.reduce((sum, item) => sum + Number(item.rejectedByRelevance || 0), 0),
      uniqueCandidates: candidates.length,
      families,
      familyCount: families.length,
      candidates: candidates.map(candidate => ({
        id: candidate.id, name: candidate.name,
        family: candidate.interventionFamily || [],
        source: candidate.discovery?.source || null,
        url: candidate.discovery?.externalId || candidate.discovery?.provenance?.[0]?.url || null
      })),
      sourceDiagnostics: discovery.sourceSearches.map(source => ({
        sourceId: source.sourceId, requests: source.queriesAttempted,
        failures: source.failedQueryCount, status: source.status
      }))
    });
  }
  const baselineIds = new Set(results.find(arm => arm.id === 'baseline').candidates.map(item => item.id));
  for (const arm of results) {
    const ids = new Set(arm.candidates.map(item => item.id));
    arm.uniqueVsBaseline = [...ids].filter(id => !baselineIds.has(id)).length;
    arm.overlapWithBaseline = [...ids].filter(id => baselineIds.has(id)).length;
  }
  return {
    schemaVersion: 'vidik.retrieval-tournament.v1',
    problem, geography, jurisdiction, queriesPerSource,
    sourceIds: sources.map(source => source.sourceId),
    arms: results,
    ranking: [...results].sort((a, b) =>
      b.uniqueCandidates - a.uniqueCandidates ||
      b.familyCount - a.familyCount ||
      a.failedRequests - b.failedRequests
    ).map((arm, index) => ({ rank: index + 1, id: arm.id,
      uniqueCandidates: arm.uniqueCandidates, familyCount: arm.familyCount,
      uniqueVsBaseline: arm.uniqueVsBaseline, failedRequests: arm.failedRequests
    }))
  };
}

module.exports = { runEvidencePipeline, runRetrievalTournament };
