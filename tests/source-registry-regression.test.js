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
  const australianCatalogue = SOURCE_REGISTRY.find(source => source.sourceId === 'au-open-data-program-discovery');
  assert.ok(australianCatalogue, 'retain the Australian catalogue in the governed registry');
  assert.equal(australianCatalogue.enabled, false, 'the repeatedly failing Australian catalogue must remain disabled until revalidated');
  assert.match(australianCatalogue.disabledReason, /HTTP 503/, 'document the live-health evidence behind the disabled state');
  assert.equal(sources.some(source => source.sourceId === 'au-open-data-program-discovery'), false, 'disabled catalogue must not enter active discovery');
});

test('Ontario CKAN discovery uses the documented language-prefixed API route and conservative pacing', () => {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === 'ca-ontario-program-discovery');
  assert.ok(source);
  assert.equal(source.url, 'https://data.ontario.ca/en/api/3/action/package_search?q=');
  assert.equal(source.requestIntervalMs, 3000);
});
