'use strict';

// Independent, bounded plans for the next acquisition experiments.
// These plans create search leads only; they do not assert intervention effectiveness.

function clean(values) {
  return [...new Set((values || []).map(value => String(value || '').trim()).filter(Boolean))];
}

function buildNextWaveDiscoveryPlans({
  problem, geography, mechanisms = [], controlledTerms = [], jurisdictionTerms = {},
  citedWorkIds = [], maxQueries = 2
} = {}) {
  const subject = String(problem || '').trim();
  const place = String(geography || '').trim();
  if (!subject || !place) throw new Error('problem-and-geography-required');
  if (!Number.isInteger(maxQueries) || maxQueries < 1 || maxQueries > 5) {
    throw new Error('next-wave-query-budget-out-of-range');
  }

  const terms = clean(controlledTerms);
  const mechanismsClean = clean(mechanisms);
  const localTerms = clean(jurisdictionTerms[place] || jurisdictionTerms.default || []);
  const seeds = clean(citedWorkIds);

  const make = (id, strategy, candidates, metadata = {}) => ({
    id, strategy,
    queries: clean(candidates).slice(0, maxQueries).map((query, index) => ({
      id: id + '-' + (index + 1),
      query,
      queryLayer: strategy,
      rationale: metadata.rationale || strategy,
      requiresSeed: Boolean(metadata.requiresSeed),
      seedIds: metadata.requiresSeed ? seeds.slice(0, 10) : []
    }))
  });

  return [
    make('controlled-vocabulary', 'controlled-vocabulary',
      terms.map(term => term + ' ' + subject + ' ' + place),
      { rationale: 'Use domain thesaurus or subject-heading terminology as a distinct query stream.' }),
    make('citation-chain', 'citation-chain',
      seeds.map(seed => 'cited-by-or-references:' + seed),
      { rationale: 'Follow citation relationships from known relevant research.', requiresSeed: true }),
    make('causal-mechanism', 'causal-mechanism',
      mechanismsClean.map(mechanism => mechanism + ' ' + subject + ' ' + place),
      { rationale: 'Search the mechanism and its link to the target outcome.' }),
    make('cross-jurisdiction', 'cross-jurisdiction',
      localTerms.map(term => term + ' ' + subject + ' ' + place),
      { rationale: 'Test jurisdiction-specific and alternate-language terminology.' }),
    make('evaluation-first', 'evaluation-first', [
      subject + ' impact evaluation measured outcomes',
      subject + ' quasi-experimental natural experiment systematic review'
    ], { rationale: 'Prioritize evaluations and measured outcomes over programme catalogues.' })
  ];
}

module.exports = { buildNextWaveDiscoveryPlans };
