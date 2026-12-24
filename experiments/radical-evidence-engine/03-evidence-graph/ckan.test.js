'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { expandCkanPackageGraph } = require('./ckan');

function response(record) {
  const bytes = Buffer.from(JSON.stringify({ success: true, result: record }));
  return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => bytes };
}
test('follows actual CKAN package relationships with bounded, deduplicated traversal', async () => {
  const calls = [];
  const source = {
    sourceId: 'ca-program-discovery', provider: 'Government of Canada Open Data',
    jurisdiction: 'CA', domain: 'intervention-universe',
    tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://open.canada.ca/data/en/api/3/action/package_search?q='
  };
  const fetchImpl = async url => {
    const id = new URL(url).searchParams.get('id');
    calls.push(id);
    if (id === 'seed') return response({
      id: 'seed', title: 'Violence prevention program',
      relationships_as_subject: [
        { subject: 'seed', object: 'linked-grant', type: 'funded-by' },
        { subject: 'seed', object: 'linked-evaluation', type: 'evaluated-by' },
        { subject: 'seed', object: 'third-link', type: 'related' }
      ]
    });
    return response({ id, title: id + ' record', notes: 'Source-linked supporting record.' });
  };
  const graph = await expandCkanPackageGraph({
    source, seeds: [{ datasetId: 'seed', source: 'ca-program-discovery', name: 'Violence prevention program' }],
    fetchImpl, maxSeedRecords: 1, maxRelatedPerSeed: 2
  });
  assert.deepEqual(calls, ['seed','linked-grant','linked-evaluation']);
  assert.equal(graph.nodes.length, 3);
  assert.equal(graph.edges.length, 2);
  assert.equal(graph.failures.length, 0);
  assert.ok(graph.edges.every(edge => edge.provenance.includes('package_show')));
});
