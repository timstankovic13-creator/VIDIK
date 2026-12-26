'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSemanticVocabularyPlan, searchPaperVocabulary } = require('./semantic-vocabulary');
const { SOURCE_REGISTRY } = require('../../js/source-registry');

test('generates alternative terminology for an unseen holdout problem', () => {
  const plan = buildSemanticVocabularyPlan('reduce intimate partner violence', { maxQueries: 2 });
  assert.equal(plan.queries.length, 2);
  assert.equal(plan.queries[0].query, 'domestic abuse prevention');
  assert.equal(plan.queries[0].relationship, 'close-synonym');
  assert.equal(plan.queries[1].query, 'family violence intervention');
});

test('preserves semantic distinctions for related but non-equivalent terms', () => {
  const plan = buildSemanticVocabularyPlan('reduce social isolation among seniors', { maxQueries: 4 });
  assert.equal(plan.queries.find(item => item.query === 'community participation for older people').relationship, 'related-concept');
  assert.equal(plan.queries.find(item => item.query === 'befriending services for older adults').relationship, 'intervention-concept');
});

test('enforces bounded query budget and rejects empty prompts', () => {
  assert.throws(() => buildSemanticVocabularyPlan('crime', { maxQueries: 9 }), /budget-invalid/);
  assert.throws(() => buildSemanticVocabularyPlan('  '), /problem-required/);
});

test('uses supplied mechanisms as explicitly labelled search leads for unmapped problems', () => {
  const plan = buildSemanticVocabularyPlan('reduce violent crime', { mechanisms: ['focused deterrence', 'violence interruption'] });
  assert.equal(plan.queries.length, 2);
  assert.equal(plan.queries[0].query, 'focused deterrence');
  assert.equal(plan.queries[0].relationship, 'mechanism-concept');
  assert.match(plan.queries[0].rationale, /User-supplied causal mechanism/);
});

test('mines alternative terminology from Crossref paper abstracts and searches a follow-up phrase', async () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'crossref-works');
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    return new Response(JSON.stringify({ message: { items: [{
      DOI: '10.1234/example.1',
      title: ['Community interventions for intimate partner violence'],
      abstract: 'This evaluation examines safety planning and advocacy intervention services for survivors.'
    }] } }), { headers: { 'content-type': 'application/json' } });
  };
  const result = await searchPaperVocabulary({
    problem: 'reduce intimate partner violence',
    seedQuery: 'domestic abuse prevention',
    mechanisms: ['safety planning'],
    source,
    fetchImpl
  });
  assert.equal(result.initialRecordCount, 1);
  assert.ok(result.discoveredTerms.some(item => item.term === 'safety planning'));
  assert.equal(result.followupPlan[0].query, 'safety planning');
  assert.equal(result.requests, 2);
  assert.equal(calls.length, 2);
  assert.equal(result.effectsImported, false);
});
