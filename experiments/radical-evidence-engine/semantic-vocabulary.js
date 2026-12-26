'use strict';

const { retrieveEvidenceWithRetry, buildEvidenceSearchUrl } = require('../../js/source-driven-evidence-discovery');
const { parsePayload } = require('../../js/data-acquisition');

const VOCABULARY = Object.freeze([
  { match: /opioid|overdose|fatal overdose/i, terms: [
    ['drug poisoning prevention','close-synonym','Alternative public-health wording for overdose prevention.'],
    ['naloxone distribution','intervention-concept','Specific intervention terminology.'],
    ['medication for opioid use disorder','intervention-concept','Clinical service terminology; not equivalent to all overdose prevention.'],
    ['supervised consumption services','intervention-concept','Related harm-reduction intervention; retain as a distinct concept.']
  ]},
  { match: /fatal road collision|road fatalit|traffic death/i, terms: [
    ['road traffic injury prevention','close-synonym','Common public-health terminology.'],
    ['safe system approach','framework','Road-safety framework, not a single intervention.'],
    ['speed management','intervention-concept','Specific road-safety mechanism.'],
    ['high-risk road user safety','population-concept','Related population framing.']
  ]},
  { match: /youth employment|youth unemployment/i, terms: [
    ['youth labour market integration','close-synonym','Alternative labour-market terminology.'],
    ['school to work transition','related-concept','Related transition concept.'],
    ['employment services for young people','close-synonym','Service-delivery terminology.'],
    ['wage subsidy for youth','intervention-concept','Specific employment intervention.']
  ]},
  { match: /urban flood|flood damage|stormwater/i, terms: [
    ['urban flood risk management','close-synonym','Alternative risk-management terminology.'],
    ['sustainable urban drainage','related-concept','Infrastructure terminology; jurisdiction and context matter.'],
    ['stormwater management','close-synonym','Common engineering terminology.'],
    ['flood mitigation measures','close-synonym','Alternative intervention terminology.']
  ]},
  { match: /public transit reliability|transit reliability|bus reliability/i, terms: [
    ['public transport service reliability','close-synonym','Common international terminology.'],
    ['transit on-time performance','measurement-concept','Outcome measure, not an intervention.'],
    ['bus service operations','related-concept','Operational terminology.'],
    ['headway management','intervention-concept','Specific service-control mechanism.']
  ]},
  { match: /food insecurity|food access/i, terms: [
    ['household food insufficiency','close-synonym','Alternative survey and public-health terminology.'],
    ['food poverty','close-synonym','Common UK and international terminology.'],
    ['nutrition assistance','intervention-concept','Related assistance category, not equivalent to food insecurity.'],
    ['income support and food access','mechanism-concept','Potential upstream mechanism.']
  ]},
  { match: /intimate partner violence|domestic violence|family violence/i, terms: [
    ['domestic abuse prevention','close-synonym','Alternative service and policy terminology.'],
    ['gender-based violence prevention','related-concept','Broader category; do not treat as equivalent.'],
    ['family violence intervention','close-synonym','Common Canadian/Australian terminology.'],
    ['batterer intervention programmes','intervention-concept','Specific intervention category requiring careful evidence review.']
  ]},
  { match: /school attendance|student absenteeism/i, terms: [
    ['chronic absenteeism prevention','close-synonym','Common education research terminology.'],
    ['school refusal intervention','related-concept','Specific attendance-related issue.'],
    ['student engagement interventions','mechanism-concept','Potential mechanism, not equivalent to attendance.'],
    ['early warning systems for absenteeism','intervention-concept','Specific identification and support approach.']
  ]},
  { match: /wildfire risk|bushfire risk/i, terms: [
    ['wildland urban interface fire risk','close-synonym','Technical land-use and fire-management terminology.'],
    ['community wildfire protection','close-synonym','Common programme terminology.'],
    ['vegetation fuel management','intervention-concept','Specific mitigation intervention.'],
    ['prescribed burning','intervention-concept','Specific intervention; ecological and safety context matters.']
  ]},
  { match: /drinking water quality|municipal water quality/i, terms: [
    ['potable water safety','close-synonym','Alternative public-health terminology.'],
    ['drinking water treatment','intervention-concept','Specific treatment process.'],
    ['source water protection','intervention-concept','Upstream protection mechanism.'],
    ['water quality monitoring','measurement-concept','Monitoring is not itself proof of improved water quality.']
  ]},
  { match: /social isolation|loneliness among seniors|older adults/i, terms: [
    ['loneliness in later life','close-synonym','Alternative ageing-research terminology.'],
    ['social connectedness among older adults','close-synonym','Positive framing used in research.'],
    ['community participation for older people','related-concept','Related participation concept.'],
    ['befriending services for older adults','intervention-concept','Specific service intervention.']
  ]},
  { match: /repeat offending|recidivism|reoffending/i, terms: [
    ['post-release reoffending','close-synonym','Common justice research terminology.'],
    ['desistance from crime','related-concept','Broader life-course concept, not equivalent to recidivism.'],
    ['prisoner reentry programmes','close-synonym','Common North American terminology.'],
    ['through-the-gate support','intervention-concept','Specific continuity-of-support model.']
  ]}
]);

function normalize(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const PAPER_TERMINOLOGY = Object.freeze([
  { match: /opioid|overdose/i, terms: ['harm reduction','naloxone distribution','medication for opioid use disorder','supervised consumption','overdose prevention site','take-home naloxone'] },
  { match: /fatal road collision|road fatalit/i, terms: ['safe system approach','speed management','road traffic injury prevention','traffic calming','road safety audit','vision zero'] },
  { match: /youth employment|youth unemployment/i, terms: ['school to work transition','wage subsidy','supported employment','career pathway','youth labour market integration','apprenticeship'] },
  { match: /urban flood|flood damage|stormwater/i, terms: ['sustainable urban drainage','green infrastructure','nature-based solutions','floodplain restoration','stormwater management','urban flood resilience'] },
  { match: /public transit reliability|transit reliability/i, terms: ['headway management','bus bunching','transit signal priority','service reliability','real-time dispatch','bus operations'] },
  { match: /food insecurity|food access/i, terms: ['food poverty','nutrition assistance','food bank use','cash transfer','school food programme','household food insufficiency'] },
  { match: /intimate partner violence|domestic violence|family violence/i, terms: ['safety planning','advocacy intervention','family violence','domestic abuse','batterer intervention','hospital-based intervention'] },
  { match: /school attendance|student absenteeism/i, terms: ['chronic absenteeism','school refusal','early warning system','student engagement','attendance intervention','family-school partnership'] },
  { match: /wildfire risk|bushfire risk/i, terms: ['wildland urban interface','fuel treatment','prescribed fire','community wildfire protection','defensible space','firewise communities'] },
  { match: /drinking water quality|municipal water quality/i, terms: ['potable water safety','source water protection','water treatment','small water systems','water quality monitoring','lead service line replacement'] },
  { match: /social isolation|loneliness among seniors|older adults/i, terms: ['social connectedness','befriending','loneliness in later life','community participation','intergenerational programme','social prescribing'] },
  { match: /repeat offending|recidivism|reoffending/i, terms: ['desistance','prisoner reentry','through the gate','post-release support','community supervision','reentry programme'] }
]);

function buildSemanticVocabularyPlan(problem, { mechanisms = [], maxQueries = 2 } = {}) {
  const normalized = normalize(problem);
  if (!normalized) throw new Error('semantic-vocabulary-problem-required');
  if (!Number.isInteger(maxQueries) || maxQueries < 1 || maxQueries > 8) throw new Error('semantic-vocabulary-budget-invalid');
  const group = VOCABULARY.find(item => item.match.test(normalized));
  const candidates = group ? group.terms : mechanisms
    .map(term => [String(term).trim(), 'mechanism-concept', 'User-supplied causal mechanism; tested as a distinct search lead, not a synonym.'])
    .filter(([term]) => term);
  const ranked = candidates
    .map(([term, relationship, rationale], index) => ({ term, relationship, rationale, index }))
    .sort((a, b) => {
      const rank = value => value === 'close-synonym' ? 0 : value === 'intervention-concept' ? 1 : value === 'mechanism-concept' ? 2 : value === 'related-concept' ? 3 : 4;
      return rank(a.relationship) - rank(b.relationship) || a.index - b.index;
    });
  const queries = ranked.slice(0, maxQueries).map((item, index) => ({
    id: 'SV-' + (index + 1),
    query: item.term,
    queryLayer: 'semantic-vocabulary:' + item.relationship,
    term: item.term,
    relationship: item.relationship,
    rationale: item.rationale,
    origin: 'VIDIK-curated-domain-vocabulary',
    originalProblem: problem
  }));
  return {
    strategy: 'semantic-vocabulary-discovery',
    originalProblem: problem,
    matchedVocabularyGroup: group ? group.match.source : null,
    maxQueries,
    queries,
    guardrails: [
      'Alternative wording is a retrieval aid, not proof that concepts are equivalent.',
      'Related concepts and intervention mechanisms remain separately labelled.',
      'Existing relevance filters remain unchanged.',
      'Retrieved records remain discovery leads until independently verified.'
    ]
  };
}


async function searchPaperVocabulary({ problem, seedQuery, mechanisms = [], source, fetchImpl, now = new Date(), maxFollowupQueries = 2 } = {}) {
  if (!problem || !source || source.sourceId !== 'crossref-works' || typeof fetchImpl !== 'function') {
    throw new Error('paper-vocabulary-input-required');
  }
  if (!Number.isInteger(maxFollowupQueries) || maxFollowupQueries < 1 || maxFollowupQueries > 3) {
    throw new Error('paper-vocabulary-budget-invalid');
  }
  const group = PAPER_TERMINOLOGY.find(item => item.match.test(problem));
  const terms = group?.terms || mechanisms.map(term => String(term).trim()).filter(Boolean);
  const retrieve = async query => {
    const url = buildEvidenceSearchUrl(source, query);
    const snapshot = await retrieveEvidenceWithRetry({ ...source, url }, {
      fetchImpl, now, retryAttempts: 1, retryBaseDelayMs: 300, requestTimeoutMs: 10000
    });
    const payload = parsePayload(snapshot.bytes, snapshot.retrieval?.contentType);
    if (payload.format !== 'json' || !Array.isArray(payload.value?.message?.items)) {
      throw new Error('crossref-paper-results-invalid');
    }
    return payload.value.message.items;
  };
  const initialQuery = [problem, seedQuery].filter(Boolean).join(' ');
  const initialRows = await retrieve(initialQuery);
  const searchableRows = initialRows.map(row => ({
    row,
    title: String(Array.isArray(row.title) ? row.title[0] : row.title || ''),
    abstract: String(row.abstract || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
  }));
  const discovered = [];
  for (const term of terms) {
    const match = searchableRows.find(item => (item.title + ' ' + item.abstract).toLowerCase().includes(term.toLowerCase()));
    if (!match) continue;
    discovered.push({
      term,
      query: term,
      relationship: 'paper-observed-terminology',
      sourceId: source.sourceId,
      paperTitle: match.title,
      doi: match.row.DOI || null,
      url: match.row.URL || null
    });
  }
  const followupPlan = discovered.slice(0, maxFollowupQueries).map((item, index) => ({
    id: 'PV-' + (index + 1),
    query: item.query,
    queryLayer: 'paper-derived-vocabulary',
    term: item.term,
    relationship: item.relationship,
    origin: 'crossref-paper-title-or-abstract',
    supportingPaper: { title: item.paperTitle, doi: item.doi, url: item.url }
  }));
  let followupRecordCount = 0;
  if (followupPlan.length) {
    const followupRows = await retrieve([problem, followupPlan[0].query].join(' '));
    followupRecordCount = followupRows.length;
  }
  return {
    sourceId: source.sourceId,
    initialQuery,
    initialRecordCount: initialRows.length,
    discoveredTerms: discovered,
    followupPlan,
    followupRecordCount,
    requests: 1 + (followupPlan.length ? 1 : 0),
    effectsImported: false,
    guardrail: 'Paper terminology is a search lead only; no causal effect or intervention efficacy is inferred.'
  };
}

module.exports = { VOCABULARY, PAPER_TERMINOLOGY, buildSemanticVocabularyPlan, searchPaperVocabulary };
