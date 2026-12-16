'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { filterCataloguePackagesByLicense } = require('../js/source-license-policy');

test('catalogue license allowlist admits reusable packages and rejects unclear or restrictive terms', () => {
  const source = { sourceId: 'sa-open-data-program-discovery', licensePolicy: 'package-allowlist', allowedLicenseIds: ['cc-by','cc-by-4.0','cc0'] };
  const input = { success: true, result: { count: 3, results: [
    { id: 'a', license_id: 'cc-by' },
    { id: 'b', license_id: 'other-open' },
    { id: 'c', license_id: null }
  ] } };
  const result = filterCataloguePackagesByLicense(input, source);
  assert.deepEqual(result.payload.result.results.map(row => row.id), ['a']);
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.rejections.length, 2);
  assert.ok(result.rejections.every(item => item.reason === 'source-license-not-cleared'));
});

test('unknown catalogue license metadata fails closed', () => {
  const result = filterCataloguePackagesByLicense({ result: { count: 1 } }, { sourceId: 'vic', licensePolicy: 'package-allowlist' });
  assert.equal(result.acceptedCount, 0);
  assert.equal(result.rejections[0].reason, 'catalogue-license-metadata-unavailable');
});

test('sources without a package-level license policy retain existing behavior', () => {
  const payload = { result: { results: [{ id: 'existing' }] } };
  assert.equal(filterCataloguePackagesByLicense(payload, {}).payload, payload);
});
