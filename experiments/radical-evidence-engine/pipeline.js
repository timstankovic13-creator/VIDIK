'use strict';

const { compileEvidenceRequirements, buildRetrievalArms, reciprocalRankFusion, scoreArmYield } = require('./strategy-tournament');
const planInterventionFirst = require('./01-intervention-first/planner');
const planMechanisms = require('./02-mechanism-first/planner');
const expandGraph = require('./03-evidence-graph/graph');
const extractAtoms = require('./04-evidence-atoms/extract');
const { compareArms } = require('./05-search-tournament/tournament');
const verifyClaims = require('./06-decision-verification/verify');
const { expandCkanPackageGraph } = require('./03-evidence-graph/ckan');
const { discoverSourceDrivenInterventions } = require('../../js/source-driven-intervention-discovery');
const { SOURCE_REGISTRY } = require('../../js/source-registry');
const { buildSemanticVocabularyPlan, searchPaperVocabulary } = require('./semantic-vocabulary');
const { classifyCatalogueRecord, summarizeCandidateRecordTypes } = require('./candidate-quality');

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
      claimType: 'intervention-discovery-lead',
      evidenceTier: 'discovery-lead',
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
  const verification = verifyClaims({ claims, evidenceAtoms: atoms });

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
      discoveryLeadCount: atoms.filter(atom => atom.evidenceTier === 'discovery-lead').length,
      measuredEvidenceAtomCount: atoms.filter(atom => atom.evidenceTier !== 'discovery-lead' && atom.outcome && (atom.effectEstimate !== null && atom.effectEstimate !== undefined || atom.effectSize !== null && atom.effectSize !== undefined) && (atom.design || atom.studyDesign)).length,
      verifiedClaims: verification.filter(claim => claim.status === 'verified').length,
      recommendationEligible: discovery.recommendationEligible === true
    }
  };
}


// Runs six genuinely independent query plans through the production source adapters.
// Each arm receives the same source set, query budget, relevance filter and timeout policy.
// Automatic family/literature expansions are disabled so one arm cannot borrow another's work.
async function runRetrievalTournament({
  problem, geography, jurisdiction = 'CA', workspace = 'municipal',
  mechanisms = [], sources, fetchImpl, queriesPerSource = 2, providerRequestSlot
} = {}) {
  if (!Array.isArray(sources) || !sources.length || typeof fetchImpl !== 'function') {
    throw new Error('tournament-sources-and-fetch-required');
  }
  const baseline = require('../../js/source-driven-intervention-discovery').buildDiscoveryQueryPlan;
  const interventionPlan = planInterventionFirst({ problem, geography });
  const mechanismPlan = planMechanisms({ problem, geography, mechanisms });
  const semanticPlan = buildSemanticVocabularyPlan(problem, { mechanisms, maxQueries: queriesPerSource });
  const crossrefSource = SOURCE_REGISTRY.find(source => source.sourceId === 'crossref-works');
  let paperVocabulary;
  try {
    paperVocabulary = await searchPaperVocabulary({ problem, seedQuery: semanticPlan.queries[0]?.query, mechanisms, source: crossrefSource, fetchImpl, maxFollowupQueries: queriesPerSource });
  } catch (error) {
    paperVocabulary = { sourceId: 'crossref-works', initialRecordCount: 0, discoveredTerms: [], followupPlan: [], requests: 1, error: String(error?.message || error), effectsImported: false };
  }
  const baselinePlan = baseline(problem, workspace, queriesPerSource).slice(0, queriesPerSource);
  const arms = [
    { id: 'baseline', plan: baselinePlan },
    { id: 'intervention-first', plan: interventionPlan.slice(0, queriesPerSource).map(x => ({ query: x.query, queryLayer: 'intervention-first:' + x.sourceType })) },
    { id: 'mechanism-first', plan: mechanismPlan.slice(0, queriesPerSource).map(x => ({ query: x.query, queryLayer: 'mechanism-first:' + x.mechanism })) },
    { id: 'hybrid', plan: [
      ...interventionPlan.slice(0, 1).map(x => ({ query: x.query, queryLayer: 'hybrid:intervention' })),
      ...mechanismPlan.slice(0, Math.max(0, queriesPerSource - 1)).map(x => ({ query: x.query, queryLayer: 'hybrid:mechanism' }))
    ] },
    { id: 'semantic-vocabulary', plan: semanticPlan.queries.map(item => ({ ...item })) },
    { id: 'paper-derived-vocabulary', plan: paperVocabulary.followupPlan.map(item => ({ ...item })) }
  ];
  const results = [];
  for (const arm of arms) {
    const armSources = sources.map(source => ({ ...source, queryLimit: queriesPerSource }));
    const discovery = await discoverSourceDrivenInterventions({
      problem, jurisdiction, workspace, sources: armSources, fetchImpl,
      ...(providerRequestSlot ? { providerRequestSlot } : {}),
      queryPlanOverride: arm.plan, disableAutomaticExpansions: true, exhaustQueryPlan: true
    });
    const candidates = discovery.candidates || [];
    const attempts = discovery.sourceSearches.flatMap(source => source.attempts || []);
    const families = [...new Set(candidates.flatMap(candidate => candidate.interventionFamily || []))].sort();
    results.push({
      id: arm.id,
      plannedQueries: arm.plan.map(item => item.query),
      plannedQueryMetadata: arm.plan.map(item => ({ query: item.query, queryLayer: item.queryLayer, relationship: item.relationship || null, rationale: item.rationale || null, origin: item.origin || null, supportingPaper: item.supportingPaper || null })),
      requestCount: attempts.filter(item => item.requestDispatched !== false).length,
      queryAttemptCount: attempts.length,
      failedRequests: attempts.filter(item => item.status === 'search-failed' && item.requestDispatched !== false).length,
      failedQueryAttempts: attempts.filter(item => item.status === 'search-failed').length,
      cooldownSuppressions: attempts.filter(item => item.cooldownSuppressed === true || item.failureStage === 'provider-cooldown').length,
      rateLimitedRequests: attempts.filter(item => item.failureClass === 'rate-limited' && item.requestDispatched !== false).length,
      recordsConsidered: attempts.reduce((sum, item) => sum + Number(item.recordsConsidered || 0), 0),
      extractedCandidates: attempts.reduce((sum, item) => sum + Number(item.extractedCandidates || item.candidatesReturned || 0), 0),
      rejectedByRelevance: attempts.reduce((sum, item) => sum + Number(item.rejectedByRelevance || 0), 0),
      relevantExtractedCandidates: attempts.reduce((sum, item) => sum + Number(item.candidatesReturned || 0), 0),
      relevanceAcceptanceProxy: (() => { const accepted = attempts.reduce((sum, item) => sum + Number(item.candidatesReturned || 0), 0); const rejected = attempts.reduce((sum, item) => sum + Number(item.rejectedByRelevance || 0), 0); return accepted + rejected ? accepted / (accepted + rejected) : null; })(),
      uniqueCandidates: candidates.length,
      expectedFamilies: discovery.interventionUniverse?.expectedInterventionFamilies || [],
      missingFamilies: discovery.interventionUniverse?.missingInterventionFamilies || [],
      familyCoverageRatio: Number(discovery.interventionUniverse?.coverageRatio || 0),
      families,
      familyCount: families.length,
      candidateRecordTypeCounts: summarizeCandidateRecordTypes(candidates),
      candidates: candidates.map(candidate => ({
        id: candidate.id, name: candidate.name, canonicalName: candidate.canonicalName || candidate.name,
        family: candidate.interventionFamily || [],
        source: candidate.discovery?.source || null,
        datasetId: candidate.discovery?.datasetId || null,
        discoveryText: candidate.discoveryText || candidate.description || candidate.name,
        recordType: classifyCatalogueRecord(candidate),
        url: candidate.discovery?.externalId || candidate.discovery?.provenance?.[0]?.url || null
      })),
      sourceDiagnostics: discovery.sourceSearches.map(source => ({
        sourceId: source.sourceId,
        requests: (source.attempts || []).filter(attempt => attempt.requestDispatched !== false).length,
        queryAttempts: source.queriesAttempted,
        failures: (source.attempts || []).filter(attempt => attempt.status === 'search-failed' && attempt.requestDispatched !== false).length,
        cooldownSuppressions: (source.attempts || []).filter(attempt => attempt.cooldownSuppressed === true || attempt.failureStage === 'provider-cooldown').length,
        status: source.status,
        failureClasses: source.failureClasses || {},
        failureStages: source.failureStages || {},
        failureAttempts: (source.attempts || [])
          .filter(attempt => attempt.status === 'search-failed')
          .map(attempt => ({
            query: attempt.query,
            queryLayer: attempt.queryLayer || null,
            failureClass: attempt.failureClass || null,
            failureStage: attempt.failureStage || null,
            failureStatus: attempt.failureStatus || null,
            providerReason: attempt.providerReason || null,
            failureReason: attempt.failureReason || null,
            retryAfterMs: Number.isFinite(attempt.retryAfterMs) ? attempt.retryAfterMs : null
          }))
      }))
    });
  }
  const allCandidates = [...new Map(results.flatMap(arm => arm.candidates)
    .filter(candidate => candidate.canonicalName || candidate.name)
    .map(candidate => [String(candidate.canonicalName || candidate.name).toLowerCase(), candidate])).values()];
  const graphBySource = [];
  for (const source of sources) {
    const seeds = allCandidates.filter(candidate => candidate.source === source.sourceId && candidate.datasetId);
    if (!seeds.length) continue;
    graphBySource.push({
      sourceId: source.sourceId,
      ...(await expandCkanPackageGraph({ source, seeds, fetchImpl, maxSeedRecords: 1, maxRelatedPerSeed: 2 }))
    });
  }
  const evidenceAtoms = extractAtoms({
    sourceId: sources.map(source => source.sourceId).join('+'),
    passages: allCandidates.map(candidate => ({
      text: candidate.discoveryText, intervention: candidate.name,
      claimType: 'program-description', evidenceTier: 'discovery-lead', outcome: null,
      effectEstimate: null, locator: candidate.url
    }))
  });
  const verification = verifyClaims({
    evidenceAtoms,
    claims: allCandidates.map((candidate, index) => ({
      text: 'An official catalogue record describes this intervention: ' + candidate.name,
      supportingEvidence: evidenceAtoms[index] ? [evidenceAtoms[index].id] : [],
      targetJurisdiction: jurisdiction, sourceJurisdictions: [jurisdiction]
    }))
  });
  const baselineNames = new Set(results.find(arm => arm.id === 'baseline').candidates.map(item => String(item.canonicalName || item.name).toLowerCase()));
  for (const arm of results) {
    const names = new Set(arm.candidates.map(item => String(item.canonicalName || item.name).toLowerCase()));
    arm.uniqueVsBaseline = [...names].filter(name => !baselineNames.has(name)).length;
    arm.overlapWithBaseline = [...names].filter(name => baselineNames.has(name)).length;
  }
  return {
    schemaVersion: 'vidik.retrieval-tournament.v1',
    problem, geography, jurisdiction, queriesPerSource,
    sourceIds: sources.map(source => source.sourceId),
    paperVocabulary,
    arms: results,
    graph: { nodes: graphBySource.flatMap(item => item.nodes), edges: graphBySource.flatMap(item => item.edges), failures: graphBySource.flatMap(item => item.failures), sources: graphBySource },
    evidenceAtoms,
    verification,
    candidateRecordTypeCounts: summarizeCandidateRecordTypes(allCandidates),
    verificationSummary: {
      total: verification.length,
      independentlyVerified: verification.filter(item => item.status === 'verified').length,
      awaitingIndependentVerification: verification.filter(item => item.status === 'needs-independent-verification').length,
      discoveryLeads: evidenceAtoms.filter(atom => atom.evidenceTier === 'discovery-lead').length,
      measuredEvidenceAtoms: evidenceAtoms.filter(atom =>
        atom.evidenceTier !== 'discovery-lead' && atom.outcome &&
        (atom.effectEstimate !== null && atom.effectEstimate !== undefined || atom.effectSize !== null && atom.effectSize !== undefined) &&
        (atom.design || atom.studyDesign)
      ).length
    },
    rankingBasis: 'descriptive only: unique relevant catalogue leads, expected-family coverage, relevance-gate acceptance and failures; not a gold-standard causal-evidence score',
    ranking: [...results].sort((a, b) =>
      b.familyCoverageRatio - a.familyCoverageRatio ||
      b.relevanceAcceptanceProxy - a.relevanceAcceptanceProxy ||
      b.uniqueCandidates - a.uniqueCandidates ||
      a.failedRequests - b.failedRequests
    ).map((arm, index) => ({ rank: index + 1, id: arm.id,
      uniqueCandidates: arm.uniqueCandidates, familyCount: arm.familyCount,
      uniqueVsBaseline: arm.uniqueVsBaseline, failedRequests: arm.failedRequests
    }))
  };
}

module.exports = { runEvidencePipeline, runRetrievalTournament };
