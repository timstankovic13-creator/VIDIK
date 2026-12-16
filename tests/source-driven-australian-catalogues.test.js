'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { SOURCE_REGISTRY } = require('../js/source-registry');
const { selectInterventionSources, buildCkanSearchUrl, discoverSourceDrivenInterventions, sourceMatchesJurisdiction } = require('../js/source-driven-intervention-discovery');

test('Australian state catalogues are selected only for Australia and use CKAN URLs', () => {
  const au = selectInterventionSources({ problem: 'improve rural healthcare access', jurisdiction: 'AU' });
  const sa = au.find(source => source.sourceId === 'sa-open-data-program-discovery');
  const vic = au.find(source => source.sourceId === 'vic-open-data-program-discovery');
  assert.ok(sa);
  assert.ok(vic);
  assert.equal(au.some(source => source.sourceId === 'au-open-data-program-discovery'), false);
  assert.ok(buildCkanSearchUrl(sa, 'rural healthcare').includes('data.sa.gov.au'));
  assert.ok(buildCkanSearchUrl(vic, 'rural healthcare').includes('discover.data.vic.gov.au'));
  const ca = selectInterventionSources({ problem: 'improve rural healthcare access', jurisdiction: 'CA' });
  assert.equal(ca.some(source => ['sa-open-data-program-discovery','vic-open-data-program-discovery'].includes(source.sourceId)), false);
});

test('disabled federal catalogue cannot be reintroduced through explicit source lists', () => {
  const disabled = SOURCE_REGISTRY.find(source => source.sourceId === 'au-open-data-program-discovery');
  assert.ok(disabled && disabled.enabled === false);
  assert.equal(sourceMatchesJurisdiction(disabled, 'AU'), false);
});

test('Australian catalogue discovery is capped and rejects uncleared package licences before extraction', async () => {
  const sources = SOURCE_REGISTRY.filter(source => ['sa-open-data-program-discovery','vic-open-data-program-discovery'].includes(source.sourceId));
  const responseBody = {
    success: true,
    result: { count: 1, results: [{ id: 'uncleared-dataset', title: 'Community health worker program', notes: 'A rural healthcare access program', license_id: 'other-open', type: 'program' }] }
  };
  const fetchImpl = async () => ({
    ok: true, status: 200,
    headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
    arrayBuffer: async () => Buffer.from(JSON.stringify(responseBody))
  });
  const result = await discoverSourceDrivenInterventions({
    problem: 'improve rural healthcare access',
    jurisdiction: 'AU',
    workspace: 'community',
    sources,
    fetchImpl
  });
  assert.deepEqual(result.sourceSearches.map(source => source.sourceId).sort(), ['sa-open-data-program-discovery','vic-open-data-program-discovery']);
  for (const source of result.sourceSearches) {
    assert.equal(source.queryBudget, 2);
    assert.ok(source.queriesAttempted <= 2, 'state catalogue query fan-out must remain capped at two');
    assert.ok(source.licenseRejectedRecords >= 1, 'uncleared package licences must be rejected');
    assert.equal(source.candidatesReturned, 0, 'uncleared packages must never become candidates');
  }
});
