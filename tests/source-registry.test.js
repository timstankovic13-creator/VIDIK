'use strict';

const assert = require('assert');
const { SOURCE_REGISTRY, sourceRegistry, validateRegistry } = require('../js/source-registry');
const { buildAusTenderDateSource, extractAusTenderProcurementRecords } = require('../js/austender-ocds');

assert(SOURCE_REGISTRY.length >= 6, 'registry must contain core external discovery sources');
assert(validateRegistry().every(result => result.valid), 'every registry source must satisfy acquisition security contract');

const canadian = sourceRegistry({ domains: ['local-baseline'], jurisdiction: 'CA' });
assert(canadian.some(source => source.sourceId === 'ca-open-government'), 'Canadian open government source missing');

const crime = sourceRegistry({ domains: ['causal-evidence'], tags: ['violent-crime'] });
assert(crime.some(source => source.sourceId === 'campbell-crime-justice'), 'crime evidence discovery source missing');
assert(crime.some(source => source.sourceId === 'openalex-works'), 'research graph discovery source missing');
const core = SOURCE_REGISTRY.find(source => source.sourceId === 'core-works');
assert.ok(core, 'CORE alternative literature provider missing');
assert.equal(core.requestIntervalMs, 2000, 'CORE requests must remain bounded by the registered interval');
assert.match(core.licensePolicy, /commercial-approval-required/i, 'CORE must retain the commercial-use approval boundary');
assert(crime.some(source => source.sourceId === 'core-works'), 'CORE must be discoverable as an international literature source');
const ontarioPrograms = SOURCE_REGISTRY.find(source => source.sourceId === 'ca-ontario-program-discovery');
assert.equal(ontarioPrograms.requestIntervalMs, 1000, 'Ontario catalogue queries must be paced conservatively after observed 429/5xx responses');
const pubmed = SOURCE_REGISTRY.find(source => source.sourceId === 'pubmed-eutils');
assert.equal(pubmed.jurisdiction, 'international', 'PubMed must not be incorrectly restricted to US jurisdiction');
assert.equal(pubmed.requestIntervalMs, 1000, 'PubMed must remain below NCBI default request rate');
assert.ok(pubmed.licensePolicy.includes('record-level'), 'PubMed abstract reuse must preserve record-level terms');
assert.ok(sourceRegistry({ domains: ['causal-evidence'], jurisdiction: 'CA' }).some(source => source.sourceId === 'pubmed-eutils'), 'PubMed biomedical literature must be available for Canadian problems');
const semanticScholar = SOURCE_REGISTRY.find(source => source.sourceId === 'semantic-scholar-papers');
const openAire = SOURCE_REGISTRY.find(source => source.sourceId === 'openaire-graph');
const crossref = SOURCE_REGISTRY.find(source => source.sourceId === 'crossref-works');
assert.equal(openAire.requestIntervalMs, 60000, 'unauthenticated OpenAIRE must obey its 60/hour limit');
assert.match(openAire.url, /\/graph\/v4\/research-products$/, 'OpenAIRE must use the stable Graph v3 search endpoint');
const europePmc = SOURCE_REGISTRY.find(source => source.sourceId === 'europe-pmc');
assert.ok(europePmc, 'Europe PMC must remain available as a free biomedical literature aggregator');
assert.equal(europePmc.requestIntervalMs, 1000, 'Europe PMC public requests must be paced conservatively');
assert.match(openAire.license, /CC-BY.*attribution/i);
assert.match(crossref.license, /CC0.*abstracts remain/i);
assert.ok(semanticScholar, 'Semantic Scholar adapter should remain documented for future licensed use');
assert.equal(semanticScholar.enabled, false, 'default non-commercial API terms must not enter VIDIK production discovery');
assert.equal(crime.some(source => source.sourceId === 'semantic-scholar-papers'), false, 'unlicensed Semantic Scholar must be excluded from source selection');

const ranked = sourceRegistry({ domains: ['causal-evidence'] });
for (let i = 1; i < ranked.length; i++) assert(ranked[i - 1].tierRank <= ranked[i].tierRank, 'sources must be ranked by governance tier');


const dewrApprenticeship = sourceRegistry({ domains: ['intervention-universe'], jurisdiction: 'AU' })
  .find(source => source.sourceId === 'au-dewr-apprenticeship-support');
assert.ok(dewrApprenticeship, 'official DEWR apprenticeship support source missing');
assert.equal(dewrApprenticeship.accessMethod, 'official-html-programme-page', 'DEWR page must not be represented as an API');
assert.equal(dewrApprenticeship.tier, 'official_publication');
assert.match(dewrApprenticeship.license, /CC BY 4\.0/i);
assert.equal(dewrApprenticeship.attribution, 'Commonwealth of Australia');
assert.equal(dewrApprenticeship.queryLimit, 1, 'the official programme page must be acquired once per discovery');
const procurement = sourceRegistry({ domains: ['cost-resource'], jurisdiction: 'AU' });
assert(procurement.some(source => source.sourceId === 'au-austender-ocds'), 'AusTender procurement source missing');
const australianPrograms = sourceRegistry({ domains: ['intervention-universe'], jurisdiction: 'AU' });
assert(australianPrograms.some(source => source.sourceId === 'sa-open-data-program-discovery'), 'South Australian program catalogue missing');
assert(australianPrograms.some(source => source.sourceId === 'vic-open-data-program-discovery'), 'Victorian program catalogue missing');
assert.equal(australianPrograms.some(source => source.sourceId === 'au-open-data-program-discovery'), false, 'the repeatedly failing Australian federal catalogue must remain disabled until revalidated');
assert.equal(SOURCE_REGISTRY.find(source => source.sourceId === 'sa-open-data-program-discovery').licensePolicy, 'package-allowlist');
assert.equal(SOURCE_REGISTRY.find(source => source.sourceId === 'vic-open-data-program-discovery').licensePolicy, 'package-allowlist');
const austender = buildAusTenderDateSource({ from: '2026-10-01T00:00:00Z', to: '2026-10-02T00:00:00Z' });
assert(austender.url.includes('/findByDates/contractPublished/'), 'AusTender URL must use documented date search');
assert.equal(austender.domain, 'cost-resource');
assert.equal(austender.outcomeEvidence, false, 'procurement records must not be treated as outcome evidence');
assert.throws(() => buildAusTenderDateSource({ from: '2026-01-01', to: '2026-01-03' }), /1-day/);
assert.throws(() => buildAusTenderDateSource({ from: '2026-01-02', to: '2026-01-01' }), /invalid/);
const extracted = extractAusTenderProcurementRecords({ releases: [{ id: 'CN-1', date: '2026-10-01T12:00:00Z', buyer: { name: 'Agency' }, tender: { title: 'Street lighting', value: { amount: 125000, currency: 'AUD' } }, awards: [{ date: '2026-09-30', suppliers: [{ id: 'ABN-1', name: 'Supplier' }], value: { amount: 125000, currency: 'AUD' } }] }] });
assert.equal(extracted.length, 1);
assert.equal(extracted[0].valueAmount, 125000);
assert.equal(extracted[0].suppliers[0].name, 'Supplier');
assert.equal(extracted[0].outcomeEvidence, false);
assert.equal(extracted[0].evidenceRole, 'procurement-context');

console.log('source-registry.test.js: PASS');


(async () => {
  const { acquireAusTenderProcurementWindow } = require('../js/austender-ocds');
  const payload = {
    releases: [{
      id: 'CN-RUNTIME-1',
      date: '2026-10-01T12:00:00Z',
      buyer: { name: 'Department of Example' },
      tender: { title: 'Do not ingest this tender title', documents: [{ url: 'https://example.invalid/tender.pdf' }] },
      awards: [{
        id: 'AWARD-1',
        date: '2026-10-01',
        value: { amount: 250000, currency: 'AUD' },
        suppliers: [{ id: 'ABN-1', name: 'Example Supplier' }]
      }]
    }]
  };
  const runtime = await acquireAusTenderProcurementWindow({
    from: '2026-10-01T00:00:00Z',
    to: '2026-10-02T00:00:00Z',
    fetchImpl: async url => ({
      ok: true,
      status: 200,
      headers: { get: name => name === 'content-type' ? 'application/json' : null },
      arrayBuffer: async () => Uint8Array.from(Buffer.from(JSON.stringify(payload))).buffer
    }),
    providerRequestSlot: async () => () => {},
    now: new Date('2026-10-03T00:00:00Z')
  });
  assert.equal(runtime.schemaVersion, 'vidik.austender-procurement-acquisition.v1');
  assert.equal(runtime.recordCount, 1);
  assert.equal(runtime.records[0].valueAmount, 250000);
  assert.equal(runtime.records[0].currency, 'AUD');
  assert.equal(runtime.records[0].buyer, 'Department of Example');
  assert.equal(runtime.records[0].suppliers[0].name, 'Example Supplier');
  assert.equal(runtime.records[0].outcomeEvidence, false);
  assert.equal(runtime.outcomeEvidence, false);
  assert.equal(runtime.procurementContextOnly, true);
  assert.equal(runtime.tenderMaterialsExcluded, true);
  assert.ok(runtime.retrieval.contentHash, 'runtime acquisition must retain retrieval provenance');
  assert.match(runtime.retrieval.requestedUrl, /findByDates\/contractPublished/);
  const tenderOnly = extractAusTenderProcurementRecords({
    releases: [{ id: 'TENDER-ONLY', tender: { value: { amount: 999 } } }]
  });
  assert.equal(tenderOnly.length, 0, 'tender-only values must not be promoted into awarded contract costs');
  const multiAward = extractAusTenderProcurementRecords({
    releases: [{
      id: 'CN-MULTI',
      awards: [
        { id: 'AWARD-A', value: { amount: 100, currency: 'AUD' }, suppliers: [{ name: 'Supplier A' }] },
        { id: 'AWARD-B', value: { amount: 250, currency: 'AUD' }, suppliers: [{ name: 'Supplier B' }] }
      ],
      contracts: [
        { id: 'CONTRACT-A', awardID: 'AWARD-A', value: { amount: 110, currency: 'AUD' } },
        { id: 'CONTRACT-B', awardID: 'AWARD-B', value: { amount: 260, currency: 'AUD' } }
      ]
    }]
  });
  assert.equal(multiAward.length, 2, 'multi-award releases must remain separate records');
  assert.deepEqual(multiAward.map(record => record.valueAmount), [110, 260], 'each linked contract must retain its own awarded value');
  assert.deepEqual(multiAward.map(record => record.contractId), ['CONTRACT-A', 'CONTRACT-B']);
  assert.deepEqual(multiAward.map(record => record.suppliers[0].name), ['Supplier A', 'Supplier B']);

  await assert.rejects(
    acquireAusTenderProcurementWindow({
      from: '2026-10-01T00:00:00Z',
      to: '2026-10-02T00:00:00Z',
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get: () => 'text/html' },
        arrayBuffer: async () => Uint8Array.from(Buffer.from('<html>maintenance</html>')).buffer
      }),
      providerRequestSlot: async () => () => {}
    }),
    /austender-response-releases-invalid/
  );
  console.log('AusTender runtime acquisition tests passed');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });


const civicRegistry = sourceRegistry({ domains: ['causal-evidence'], jurisdiction: 'CA' })
  .find(source => source.sourceId === 'civic-experiment-registry');
assert.ok(civicRegistry, 'international civic experiment registry must be available for Canadian problems');
assert.equal(civicRegistry.accessMethod, 'public-json-experiment-registry');
assert.match(civicRegistry.license, /CC BY 4\.0/);
assert.equal(civicRegistry.requestIntervalMs, 1500);
assert.equal(civicRegistry.queryLimit, 1);
