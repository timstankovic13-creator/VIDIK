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
const campbell = SOURCE_REGISTRY.filter(source => source.sourceId.startsWith('campbell-'));
assert.equal(campbell.length, 2, 'both Campbell review catalogue entries must remain documented');
assert.ok(campbell.every(source => source.enabled === false), 'Campbell must remain out of runtime selection until stable retrieval and record-level rights are verified');
assert.ok(campbell.every(source => source.tier === 'secondary_evidence_synthesis' && source.evidenceUnit === 'systematic-review'), 'Campbell reviews must be classified as review-level syntheses, not independent primary-study families');
assert.ok(campbell.every(source => source.retrievalStatus === 'no-documented-stable-public-search-api'), 'Campbell retrieval limitation must remain explicit');
assert.ok(campbell.every(source => /article-level-cc-by-4.0-verification-required/.test(source.licensePolicy)), 'Campbell article-level license verification must remain mandatory');
assert.equal(sourceRegistry({domains:['causal-evidence'],tags:['crime']}).some(source => source.sourceId.startsWith('campbell-')), false, 'disabled Campbell review index must not enter runtime source selection');
const core = SOURCE_REGISTRY.find(source => source.sourceId === 'core-works');
assert.ok(core, 'CORE alternative literature provider missing');
assert.equal(core.requestIntervalMs, 2000, 'CORE requests must remain bounded by the registered interval');
assert.match(core.licensePolicy, /commercial-approval-required/i, 'CORE must retain the commercial-use approval boundary');
assert(crime.some(source => source.sourceId === 'core-works'), 'CORE must be discoverable as an international literature source');
const pubmed = SOURCE_REGISTRY.find(source => source.sourceId === 'pubmed-eutils');
assert.equal(pubmed.jurisdiction, 'international', 'PubMed must not be incorrectly restricted to US jurisdiction');
assert.equal(pubmed.requestIntervalMs, 1000, 'PubMed must remain below NCBI default request rate');
assert.ok(pubmed.licensePolicy.includes('record-level'), 'PubMed abstract reuse must preserve record-level terms');
assert.ok(sourceRegistry({ domains: ['causal-evidence'], jurisdiction: 'CA' }).some(source => source.sourceId === 'pubmed-eutils'), 'PubMed biomedical literature must be available for Canadian problems');
const semanticScholar = SOURCE_REGISTRY.find(source => source.sourceId === 'semantic-scholar-papers');
const openAire = SOURCE_REGISTRY.find(source => source.sourceId === 'openaire-graph');
const crossref = SOURCE_REGISTRY.find(source => source.sourceId === 'crossref-works');
assert.equal(openAire.requestIntervalMs, 60000, 'unauthenticated OpenAIRE must obey its 60/hour limit');
assert.match(openAire.license, /CC-BY.*attribution/i);
assert.match(crossref.license, /CC0.*abstracts remain/i);
assert.ok(semanticScholar, 'Semantic Scholar adapter should remain documented for future licensed use');
assert.equal(semanticScholar.enabled, false, 'default non-commercial API terms must not enter VIDIK production discovery');
assert.equal(crime.some(source => source.sourceId === 'semantic-scholar-papers'), false, 'unlicensed Semantic Scholar must be excluded from source selection');

const ranked = sourceRegistry({ domains: ['causal-evidence'] });
for (let i = 1; i < ranked.length; i++) assert(ranked[i - 1].tierRank <= ranked[i].tierRank, 'sources must be ranked by governance tier');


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
