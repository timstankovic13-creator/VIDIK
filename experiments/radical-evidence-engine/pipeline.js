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

module.exports = { runEvidencePipeline };
