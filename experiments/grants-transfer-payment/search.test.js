'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RESOURCE_ID, FIELDS, buildDataStoreSearchUrl, fetchGrantRecords } = require('./search');

test('builds a bounded DataStore query against the exact official grants resource', () => {
  const url = new URL(buildDataStoreSearchUrl({ query: 'violence prevention', limit: 5, offset: 10 }));
  assert.equal(url.origin, 'https://open.canada.ca');
  assert.equal(url.pathname, '/data/en/api/3/action/datastore_search');
  assert.equal(url.searchParams.get('resource_id'), RESOURCE_ID);
  assert.equal(url.searchParams.get('q'), 'violence prevention');
  assert.equal(url.searchParams.get('limit'), '5');
  assert.equal(url.searchParams.get('offset'), '10');
  assert.equal(url.searchParams.get('include_total'), 'false');
  assert.ok(FIELDS.includes('expected_results_en'));
  assert.ok(FIELDS.includes('agreement_value'));
  assert.throws(() => buildDataStoreSearchUrl({ query: 'x' }), /grant-search-query-too-short/);
  assert.throws(() => buildDataStoreSearchUrl({ query: 'crime', limit: 1001 }), /grant-search-limit-out-of-range/);
  assert.throws(() => buildDataStoreSearchUrl({ query: 'crime', offset: -1 }), /grant-search-offset-out-of-range/);
});

test('fetches and normalizes only bounded rows while retaining potential-only evidence status', async () => {
  let requestedUrl;
  const fetchImpl = async url => {
    requestedUrl = url;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        result: { records: [{
          ref_number: '001-2025-2026-Q1-00001',
          recipient_legal_name: 'Example Organization',
          owner_org_title: 'Public Safety Canada',
          agreement_title_en: 'Community violence prevention',
          agreement_value: '100000',
          expected_results_en: 'Improved community safety'
        }] }
      })
    };
  };
  const result = await fetchGrantRecords({ query: 'violence prevention', limit: 1, fetchImpl });
  assert.equal(new URL(requestedUrl).searchParams.get('limit'), '1');
  assert.equal(result.returned, 1);
  assert.equal(result.records[0].amount.value, 100000);
  assert.equal(result.records[0].expectedOutcome.status, 'expected-not-measured');
  assert.equal(result.evidenceBoundary.allRecordsRemainDiscoveryLeads, true);
  assert.equal(result.evidenceBoundary.verifiedClaims, 0);
  assert.equal(result.evidenceBoundary.recommendationsEligible, false);
});

test('fails explicitly for HTTP, malformed JSON, and non-queryable resources', async t => {
  await t.test('HTTP failure', async () => {
    await assert.rejects(fetchGrantRecords({ query: 'crime', fetchImpl: async () => ({ ok: false, status: 503 }) }), /grant-datastore-http:503/);
  });
  await t.test('invalid JSON', async () => {
    await assert.rejects(fetchGrantRecords({ query: 'crime', fetchImpl: async () => ({ ok: true, json: async () => { throw new Error('bad'); } }) }), /grant-datastore-invalid-json/);
  });
  await t.test('not queryable', async () => {
    await assert.rejects(fetchGrantRecords({ query: 'crime', fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, result: {} }) }) }), /grant-datastore-resource-not-queryable/);
  });
});
