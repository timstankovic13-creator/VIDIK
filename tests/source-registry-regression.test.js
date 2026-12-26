'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { SOURCE_REGISTRY, sourceRegistry, validateRegistry } = require('../js/source-registry');

test('all governed sources validate', () => {
  const results = validateRegistry();
  assert.equal(results.length, SOURCE_REGISTRY.length);
  assert.ok(results.every(result => result.valid), JSON.stringify(results));
});

test('intervention discovery registry spans multiple official catalogues', () => {
  const sources = sourceRegistry({ domains: ['intervention-universe'] });
  assert.ok(sources.length >= 5);
  assert.ok(sources.some(source => source.sourceId === 'ca-ontario-program-discovery'));
  assert.ok(sources.some(source => source.sourceId === 'uk-open-data-program-discovery'));
  assert.equal(sources.some(source => source.sourceId === 'au-open-data-program-discovery'), false, 'the repeatedly failing Australian federal catalogue must remain disabled until revalidated');
});

test('Ontario CKAN discovery uses the documented language-prefixed API route and conservative pacing', () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  assert.ok(source);
  assert.equal(source.url, 'https://data.ontario.ca/en/api/3/action/package_search?q=');
  assert.equal(source.requestIntervalMs, 3000);
});
