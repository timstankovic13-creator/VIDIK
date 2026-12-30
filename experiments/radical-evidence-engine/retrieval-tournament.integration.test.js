'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runRetrievalTournament } = require('./pipeline');

const SOURCE = {
  sourceId: 'ca-program-discovery',
  provider: 'Government of Canada Open Government Portal',
  jurisdiction: 'CA',
  domain: 'intervention-universe',
  tier: 'official_machine_readable',
  accessMethod: 'ckan-action-api',
  url: 'https://open.canada.ca/data/en/api/3/action/package_search?q=',
  queryLimit: 2
};
function response(rows) {
  const bytes = Buffer.from(JSON.stringify({ result: { results: rows } }));
  return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => bytes };
}
function packageResponse(record) {
  const bytes = Buffer.from(JSON.stringify({ success: true, result: record }));
  return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => bytes };
}
test('retrieval tournament executes six independent query arms within bounded budgets and preserves relevance gates', async () => {
  const requested = [];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    const query = parsed.searchParams.get('q') || '';
    requested.push(query);
    if (parsed.pathname.endsWith('/package_show')) return packageResponse({ id: parsed.searchParams.get('id'), title: 'Linked catalogue record', notes: 'Official catalogue record.' });
    const isMechanism = /retaliation|youth opportunity/i.test(query);
    const isProgram = /program|budget|grant|contract/i.test(query);
    const rows = isMechanism
      ? [{ id: 'm1', title: 'Community violence intervention program', notes: 'Violence interruption and victim support address retaliation risk.', tags: [{name:'violent crime'}] }]
      : isProgram
        ? [{ id: 'p1', title: 'Youth employment and mentoring program', notes: 'Paid work and mentoring provide alternatives for youth at risk of violence.', tags: [{name:'violent crime'}] }]
        : [{ id: 'b1', title: 'Violence prevention program', notes: 'Community violence prevention services.', tags: [{name:'violent crime'}] }];
    return response(rows);
  };
  const result = await runRetrievalTournament({
    problem: 'reduce violent crime', geography: 'Ottawa, Canada',
    mechanisms: ['retaliation risk', 'youth opportunity'],
    sources: [SOURCE], fetchImpl, providerRequestSlot: async () => () => {}, queriesPerSource: 1
  });
  assert.deepEqual(result.arms.map(arm => arm.id), ['baseline','intervention-first','mechanism-first','hybrid','semantic-vocabulary','paper-derived-vocabulary']);
  assert.ok(result.arms.every(arm => arm.requestCount <= 1), 'no arm may exceed the one-query source budget');
  assert.ok(result.arms.every(arm => arm.plannedQueries.length <= 1), 'every arm must keep its planned query count within budget');
  assert.ok(result.arms.every(arm => arm.candidates.every(candidate => candidate.name)), 'all candidates must pass the production extractor');
  assert.ok(result.arms.every(arm => arm.failedRequests === 0));
  assert.ok(new Set(requested).size > 2, 'arms must issue genuinely different source queries');
  assert.ok(result.arms.some(arm => arm.uniqueVsBaseline > 0), 'test fixture must demonstrate strategy-specific discoveries');
  assert.ok(result.arms.every(arm => arm.rejectedByRelevance === 0), 'no candidate may bypass or fail the production relevance gate');
  assert.ok(result.arms.every(arm => arm.relevanceAcceptanceProxy === null || arm.relevanceAcceptanceProxy === 1), 'an arm with no extracted candidates has no measurable acceptance rate');
  assert.ok(result.evidenceAtoms.every(atom => atom.claimType === 'program-description' && atom.effectEstimate === null));
  assert.ok(result.verification.every(claim => claim.status === 'needs-independent-verification'));
  assert.equal(result.graph.failures.length, 0);
  assert.ok(result.graph.nodes.length >= 1, 'graph stream must traverse a CKAN package_show record');
});


test('retrieval tournament separates cooldown suppressions from actual failed requests', async () => {
  const fetchImpl = async () => ({
    ok: false, status: 429,
    headers: { get: key => key === 'content-type' ? 'application/json' : null },
    arrayBuffer: async () => Buffer.from(JSON.stringify({ error: 'rate limited' }))
  });
  const result = await runRetrievalTournament({
    problem: 'reduce violent crime', geography: 'Ottawa, Canada',
    mechanisms: ['violence interruption'], sources: [SOURCE], fetchImpl, providerRequestSlot: async () => () => {}, queriesPerSource: 1
  });
  const baseline = result.arms.find(arm => arm.id === 'baseline');
  assert.equal(baseline.failedRequests, 1);
  assert.equal(baseline.cooldownSuppressions, 0);
  assert.equal(baseline.failedQueryAttempts, 1);
});
