'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const CATALOGUES = [
  { id: 'au-qld-open-data', name: 'Queensland Government Open Data', url: 'https://www.data.qld.gov.au/api/action/package_search?rows=2' },
  { id: 'au-nsw-data-nsw', name: 'New South Wales Data.NSW', url: 'https://data.nsw.gov.au/data/api/action/package_search?rows=2' }
];

for (const catalogue of CATALOGUES) {
  test(catalogue.name + ' CKAN API returns a structured package-search response', async () => {
    const response = await fetch(catalogue.url, {
      headers: { accept: 'application/json', 'user-agent': 'VIDIK-catalogue-health-validation/1.0' },
      signal: AbortSignal.timeout(15000)
    });
    assert.equal(response.ok, true, catalogue.id + ' HTTP status ' + response.status);
    const body = await response.json();
    assert.equal(body.success, true, catalogue.id + ' CKAN success flag');
    assert.ok(body.result && Array.isArray(body.result.results), catalogue.id + ' package results must be an array');
    assert.ok(Number.isFinite(Number(body.result.count)), catalogue.id + ' result count must be numeric');
    for (const item of body.result.results) {
      assert.ok(item.id && item.name && item.title, catalogue.id + ' packages need stable identity and title');
      assert.ok(Array.isArray(item.resources), catalogue.id + ' packages must expose a resources array');
    }
    const sample = body.result.results[0] || null;
    console.log(JSON.stringify({
      catalogue: catalogue.id,
      status: 'API_HEALTHY_CATALOGUE_LEADS_ONLY',
      packagesReturned: body.result.results.length,
      totalPackages: Number(body.result.count),
      sampleLicenseMetadataPresent: Boolean(sample && (sample.license_id || sample.license_title || sample.license_url)),
      sampleResourceCount: sample?.resources?.length || 0,
      ingestionAllowed: false,
      note: 'Live API health does not authorize ingestion; validate each dataset licence, resource format, update date, geography and provenance.'
    }));
  });
}
