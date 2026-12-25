'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSemanticVocabularyPlan } = require('./semantic-vocabulary');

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

test('returns no invented synonyms for an unmapped problem', () => {
  const plan = buildSemanticVocabularyPlan('reduce an unlisted municipal issue');
  assert.deepEqual(plan.queries, []);
});
