'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../js/source-registry');
const { FEDERATED_SOURCE_CANDIDATES } = require('../js/federated-source-catalogue');
const { selectInterventionSources, discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');
const migrations = ['003_source_catalogue_snapshots.sql','005_research_provider_licensing.sql','006_au_dewr_apprenticeship_source.sql'].map(name => path.join(__dirname,'../infra/postgres',name));
const seeded = migrations.flatMap(file => fs.readFileSync(file,'utf8').split(/ON CONFLICT\s*\(source_id\)/i)[0].split(/\r?\n/).filter(line => /^\s*\('[^']+'\s*,/.test(line)).map(line => line.match(/^\s*\('([^']+)'/)[1]));
const ids = values => values.map(value => typeof value === 'string' ? value : value.sourceId).sort();
function response(url) { const host = new URL(url).hostname; if (host === 'www.dewr.gov.au') return {ok:true,status:200,headers:{get:name=>name.toLowerCase()==='content-type'?'text/html':null},arrayBuffer:async()=>Buffer.from('<html><body>Australian Apprenticeship Support</body></html>')}; const body = host === 'api.gsa.gov' ? {results:[],after:null} : host === 'www.gov.uk' ? {results:[]} : {success:true,result:{results:[]}}; return {ok:true,status:200,headers:{get:name=>name.toLowerCase()==='content-type'?'application/json':null},arrayBuffer:async()=>Buffer.from(JSON.stringify(body))}; }
test('AU/CA/UK/US registry, PostgreSQL seed and source-search participation matrix', async () => {
 assert.equal(new Set(SOURCE_REGISTRY.map(s=>s.sourceId)).size,SOURCE_REGISTRY.length);
 assert.deepEqual(ids(seeded),ids(SOURCE_REGISTRY),'PostgreSQL source catalogue seed must match runtime registry');
 const matrix = [
  ['CA','improve public services',['ca-program-discovery','ca-ontario-program-discovery']],
  ['UK','improve public services',['uk-gov-program-discovery','uk-open-data-program-discovery']],
  ['US','improve public services',['us-open-data-program-discovery']],
  ['AU','improve public services',['sa-open-data-program-discovery','vic-open-data-program-discovery']],
  ['AU','improve apprenticeship completion',['sa-open-data-program-discovery','vic-open-data-program-discovery','au-dewr-apprenticeship-support']]
 ];
 for (const [jurisdiction,problem,expected] of matrix) {
  const selected = selectInterventionSources({jurisdiction,problem}).map(source=>({...source,queryLimit:1}));
  assert.deepEqual(ids(selected),[...expected].sort(),jurisdiction+' runtime selection mismatch: '+problem);
  const result = await discoverSourceDrivenInterventions({jurisdiction,problem,sources:selected,fetchImpl:async url=>response(url)});
  assert.deepEqual(ids(result.sourceSearches),[...expected].sort(),jurisdiction+' catalogue entries did not participate in retrieval');
  assert.ok(result.sourceSearches.every(search=>search.queriesAttempted>0));
 }
 const federal = SOURCE_REGISTRY.find(s=>s.sourceId==='au-open-data-program-discovery');
 assert.equal(federal.enabled,false,'Australian Commonwealth CKAN remains disabled after 503 history');
 assert.equal(selectInterventionSources({jurisdiction:'AU',problem:'improve public services'}).some(s=>s.sourceId===federal.sourceId),false);
 for (const id of ['au-qld-open-data','au-nsw-data-nsw']) {
  const candidate=FEDERATED_SOURCE_CANDIDATES.find(s=>s.candidateId===id);
  assert.ok(candidate,id+' must remain visible in federated inventory');
  assert.equal(candidate.ingestionAllowed,false,id+' must remain gated pending live health and dataset licence validation');
  assert.equal(SOURCE_REGISTRY.some(s=>s.sourceId===id),false,id+' must not be represented as an active runtime source');
 }
});
