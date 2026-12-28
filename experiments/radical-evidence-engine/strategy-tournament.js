'use strict';

/**
 * Experimental, provider-agnostic evidence retrieval tournament.
 * It plans evidence questions and fuses ranked result lists; it does not fetch,
 * interpret, or promote evidence into production decisions.
 */

const REQUIREMENT_TYPES = Object.freeze([
  'outcome-baseline', 'intervention-existence', 'causal-effect',
  'implementation', 'cost-resource', 'population-equity',
  'jurisdiction-fit', 'legal-authority', 'counter-evidence',
  'uncertainty'
]);

function normalize(value) {
  return String(value || '').normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function compileEvidenceRequirements({ problem, geography, horizon = 'unspecified', mechanisms = [], interventions = [] } = {}) {
  if (!String(problem || '').trim() || !String(geography || '').trim()) {
    throw new Error('experiment-problem-and-geography-required');
  }
  const common = { problem: String(problem).trim(), geography: String(geography).trim(), horizon };
  const requirements = [
    ['outcome-baseline', 'What is the local baseline, trend and outcome definition?'],
    ['intervention-existence', 'Which interventions have actually been implemented, by whom, and in what setting?'],
    ['causal-effect', 'What causal effects, comparators and uncertainty have been measured?'],
    ['implementation', 'What staffing, delivery capacity, prerequisites and implementation failures are documented?'],
    ['cost-resource', 'What are the total, marginal and recurring costs and resource requirements?'],
    ['population-equity', 'Who benefits, who bears harms, and how do effects vary across populations?'],
    ['jurisdiction-fit', 'What evidence supports transfer to the target jurisdiction and context?'],
    ['legal-authority', 'What authority, constraints and safeguards govern implementation?'],
    ['counter-evidence', 'What null, negative, conflicting or unintended effects have been reported?'],
    ['uncertainty', 'What is unknown, weakly measured or sensitive to assumptions?']
  ].map(([type, question], index) => ({
    id: 'ER-' + String(index + 1).padStart(2, '0'),
    type, question, ...common, required: true,
    status: 'unknown',
    acceptance: type === 'causal-effect'
      ? ['causal-study', 'credible-natural-experiment', 'systematic-review', 'explicit-gap']
      : type === 'intervention-existence'
        ? ['official-program-record', 'implementation-report', 'budget-or-contract-record']
        : ['primary-source', 'official-statistic', 'credible-evaluation', 'explicit-gap']
  }));
  for (const mechanism of mechanisms) requirements.push({
    id: 'ER-M-' + requirements.length,
    type: 'mechanism-evidence', question: 'What evidence links the mechanism to the problem and intervention?',
    mechanism: String(mechanism), ...common, required: true, status: 'unknown'
  });
  for (const intervention of interventions) requirements.push({
    id: 'ER-I-' + requirements.length,
    type: 'intervention-specific', question: 'What supports, contradicts or limits this intervention?',
    intervention: String(intervention), ...common, required: true, status: 'unknown'
  });
  return requirements;
}

function buildRetrievalArms({ problem, geography, mechanisms = [], interventionFamilies = [], localTerms = [] } = {}) {
  const p = String(problem || '').trim();
  const g = String(geography || '').trim();
  if (!p || !g) throw new Error('experiment-problem-and-geography-required');
  const unique = values => [...new Set(values.map(x => String(x || '').trim()).filter(Boolean))];
  return [
    { id: 'exact', strategy: 'exact-phrase', queries: unique(['"' + p + '"', p + ' ' + g]) },
    { id: 'synonym', strategy: 'controlled-vocabulary', queries: unique(localTerms) },
    { id: 'mechanism', strategy: 'mechanism-first', queries: unique(mechanisms.map(x => x + ' ' + p + ' ' + g)) },
    { id: 'intervention', strategy: 'intervention-family-first', queries: unique(interventionFamilies.map(x => x + ' ' + p + ' ' + g)) },
    { id: 'implementation', strategy: 'implementation-first', queries: unique([p + ' program implementation evaluation', p + ' budget grant contract outcomes ' + g]) },
    { id: 'counter', strategy: 'counter-evidence', queries: unique([p + ' null results unintended harms implementation failure', p + ' systematic review conflicting evidence']) }
  ];
}

function reciprocalRankFusion(rankings, { k = 60 } = {}) {
  if (!Number.isInteger(k) || k < 1) throw new Error('rrf-k-invalid');
  const scores = new Map();
  const appearances = new Map();
  for (const ranking of rankings || []) {
    const seenInList = new Set();
    (ranking.results || []).forEach((item, index) => {
      const id = String(item.id || item.url || item.doi || '').trim();
      if (!id || seenInList.has(id)) return;
      seenInList.add(id);
      scores.set(id, (scores.get(id) || 0) + 1 / (k + index + 1));
      const sources = appearances.get(id) || [];
      sources.push({ arm: ranking.arm, rank: index + 1 });
      appearances.set(id, sources);
    });
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score, appearances: appearances.get(id) || [] }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

function scoreArmYield({ retrieved = [], accepted = [], rejected = [], requestCount = 0 } = {}) {
  const unique = new Set(accepted.map(item => String(item.id || item.url || item.doi || '').trim()).filter(Boolean));
  return {
    retrieved: retrieved.length,
    accepted: unique.size,
    rejected: rejected.length,
    requestCount,
    acceptanceRate: retrieved.length ? unique.size / retrieved.length : 0,
    usefulPerRequest: requestCount ? unique.size / requestCount : 0
  };
}

function chooseNextArms(armResults, { maxArms = 2, minimumUsefulPerRequest = 0.05 } = {}) {
  return [...(armResults || [])]
    .filter(arm => !arm.exhausted && Number(arm.usefulPerRequest || 0) >= minimumUsefulPerRequest)
    .sort((a, b) => Number(b.usefulPerRequest) - Number(a.usefulPerRequest) ||
      String(a.id).localeCompare(String(b.id)))
    .slice(0, maxArms)
    .map(arm => arm.id);
}

function classifyFailureStage({ stage, status, error } = {}) {
  const code = Number(status || 0);
  if (['planning', 'retrieval', 'parsing', 'extraction', 'relevance', 'evidence-quality', 'transportability', 'synthesis'].includes(stage)) {
    return { stage, class: code === 429 ? 'provider-rate-limit' : code >= 500 ? 'provider-server-error' :
      code >= 400 ? 'provider-client-error' : String(error || 'unspecified') };
  }
  return { stage: 'unknown', class: String(error || 'unspecified') };
}

module.exports = {
  REQUIREMENT_TYPES, compileEvidenceRequirements, buildRetrievalArms,
  reciprocalRankFusion, scoreArmYield, chooseNextArms, classifyFailureStage
};
