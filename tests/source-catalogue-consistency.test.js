'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../js/source-registry');
const { FEDERATED_SOURCE_CANDIDATES, federatedSourceCandidates } = require('../js/federated-source-catalogue');

const migrationPaths = [
  path.join(__dirname, '..', 'infra/postgres/003_source_catalogue_snapshots.sql'),
  path.join(__dirname, '..', 'infra/postgres/005_research_provider_licensing.sql'),
  path.join(__dirname, '..', 'infra/postgres/006_au_dewr_apprenticeship_source.sql')
];
// The runtime catalogue is assembled across additive migrations; compare against
// all migration seed rows rather than only the original 003 bootstrap seed.
const seedRows = migrationPaths.flatMap(migrationPath => {
  const sql = fs.readFileSync(migrationPath, 'utf8');
  const seed = sql.split(/ON CONFLICT\s*\(source_id\)/i)[0];
  return seed.split(/\r?\n/).filter(line => /^\s*\('[^']+'\s*,/.test(line));
});
const seededIds = seedRows.map(line => line.match(/^\s*\('([^']+)'/)[1]);
const registryIds = SOURCE_REGISTRY.map(source => source.sourceId);

assert.equal(new Set(registryIds).size, registryIds.length, 'application source IDs must be unique');
assert.equal(new Set(seededIds).size, seededIds.length, 'database seed source IDs must be unique');
assert.deepEqual([...seededIds].sort(), [...registryIds].sort(),
  'PostgreSQL source catalogue seed and application registry must contain identical source IDs');

for (const [id, jurisdiction, accessMethod, enabled] of [
  ['core-works', 'international', 'core-v3-works-search-api', true],
  ['pubmed-eutils', 'international', 'eutils-api', true],
  ['semantic-scholar-papers', 'international', 'paper-search-api', false],
  ['au-open-data-program-discovery', 'AU', 'ckan-action-api', false]
]) {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === id);
  assert.ok(source, 'application registry missing ' + id);
  assert.equal(source.jurisdiction, jurisdiction, id + ' jurisdiction drifted');
  assert.equal(source.accessMethod, accessMethod, id + ' access method drifted');
  assert.equal(source.enabled !== false, enabled, id + ' enabled policy drifted');

  const row = seedRows.find(line => line.includes("('" + id + "',"));
  assert.ok(row, 'database seed missing row for ' + id);
  assert.ok(row.includes("'" + jurisdiction + "'"), 'database jurisdiction drifted for ' + id);
  assert.ok(row.includes("'" + accessMethod + "'"), 'database access method drifted for ' + id);
  assert.ok(row.trimEnd().endsWith(enabled ? 'true),' : 'false),'),
    'database enabled policy drifted for ' + id);
}

assert.equal(new Set(FEDERATED_SOURCE_CANDIDATES.map(item => item.candidateId)).size,
  FEDERATED_SOURCE_CANDIDATES.length, 'federated candidate IDs must be unique');
assert.equal(FEDERATED_SOURCE_CANDIDATES.length, 9, 'expected nine reviewed federated source candidates');
for (const candidate of FEDERATED_SOURCE_CANDIDATES) {
  assert.ok(candidate.discoveryUrl.startsWith('https://'), candidate.candidateId + ' must use HTTPS');
  assert.ok(candidate.roles.length > 0, candidate.candidateId + ' must declare evidence roles');
  assert.ok(candidate.gate.length > 20, candidate.candidateId + ' must declare its activation gate');
  assert.equal(candidate.ingestionAllowed, false, candidate.candidateId + ' must remain gated');
  assert.ok(!registryIds.includes(candidate.candidateId), candidate.candidateId + ' must not be an active connector');
}
assert.deepEqual(federatedSourceCandidates({ jurisdiction: 'US', roles: ['problem-outcome'] }).map(item => item.candidateId),
  ['us-epa-envirofacts', 'us-census-qwi'], 'role/jurisdiction filtering must be deterministic');


// Federated records must not be mistaken for causal effect evidence or
// production intervention candidates merely because an API is documented.
const byId = id => FEDERATED_SOURCE_CANDIDATES.find(item => item.candidateId === id);
for (const id of ['us-epa-envirofacts', 'us-census-qwi', 'ca-statcan-lode', 'ca-grants-contributions-awards']) {
  const item = byId(id);
  assert.equal(item.candidateDiscovery, false, id + ' is contextual/outcome data, not an intervention catalogue');
  assert.equal(item.causalEffectEvidence, false, id + ' must not be promoted to causal effect evidence');
}
const reporter = byId('us-nih-reporter');
assert.equal(reporter.evidenceRole, 'funded-research-project-lead');
assert.equal(reporter.candidateDiscovery, 'project-lead-only');
assert.equal(reporter.causalEffectEvidence, false, 'funded projects are not proof of impact');
assert.equal(reporter.reuseStatus, 'record-level-review-required');
const lode = byId('ca-statcan-lode');
assert.equal(lode.license, 'Open Government Licence - Canada (LODE collection; verify dataset notice)');
assert.equal(lode.ingestionAllowed, false, 'LODE remains gated until dataset endpoints and notices are verified');
assert.match(lode.gate, /baseline\/context only/);
const awards = byId('ca-grants-contributions-awards');
assert.equal(awards.evidenceRole, 'historical-transfer-payment-award-and-recipient-context');
assert.deepEqual(awards.roles, ['implementation', 'cost-resource', 'programme-delivery-context']);
assert.equal(awards.candidateDiscovery, false, 'award records must not be treated as programme options');
assert.equal(awards.causalEffectEvidence, false, 'award records must not be treated as evidence of effectiveness');
assert.equal(awards.ingestionAllowed, false, 'award ingestion remains gated pending schema and privacy review');
assert.equal(awards.licence, 'Open Government Licence - Canada');
assert.equal(awards.resourceFormat, 'csv');
assert.equal(awards.resourceSizeBytes, 2458439112);
assert.equal(awards.resourceUpdatedAt, '2026-12-04');
assert.deepEqual(awards.stableRecordKey, ['ref_number', 'amendment_number']);
assert.equal(awards.amountField, 'agreement_value');
assert.equal(awards.amountCurrency, 'CAD');
assert.ok(awards.resourceUrl.endsWith('/grants.csv'));
assert.ok(awards.schemaUrl.endsWith('/grants.json'));
assert.match(awards.gate, /streaming/i);
assert.match(awards.gate, /Business Number/i);
assert.match(awards.gate, /Expected results are intended outcomes/i);
assert.match(awards.gate, /never infer programme effectiveness/i);

for (const id of ['au-qld-open-data', 'au-nsw-data-nsw']) {
  const item = byId(id);
  assert.equal(item.jurisdiction, 'AU');
  assert.equal(item.accessMethod, 'ckan-action-api');
  assert.equal(item.candidateDiscovery, 'dataset-lead-only');
  assert.equal(item.causalEffectEvidence, false);
  assert.equal(item.ingestionAllowed, false, id + ' must remain gated pending live health and record-level licence validation');
  assert.equal(item.licensePolicy, 'package-level-review-required');
  assert.match(item.apiRoot, /\/api\/action\/$/);
}

const austender = byId('au-austender-ocds');
assert.equal(austender.jurisdiction, 'AU');
assert.equal(austender.accessMethod, 'austender-ocds-rest');
assert.equal(austender.apiRoot, 'https://api.tenders.gov.au/ocds/');
assert.equal(austender.candidateDiscovery, false, 'procurement records must not be promoted into intervention options');
assert.equal(austender.causalEffectEvidence, false, 'procurement awards must not be treated as causal outcomes');
assert.equal(austender.ingestionAllowed, false, 'AusTender remains gated pending auth, rate, response licence and completeness validation');
assert.equal(austender.resourceFormat, 'ocds-json');
assert.match(austender.gate, /amendment/i);
assert.match(austender.gate, /response-level licence/i);
assert.match(austender.gate, /not intervention effectiveness/i);


const austenderRuntime = SOURCE_REGISTRY.find(item => item.sourceId === 'au-austender-ocds');
assert.ok(austenderRuntime, 'AusTender already exists in the runtime source registry; do not duplicate it as a discovery-only lead');
assert.equal(austenderRuntime.jurisdiction, 'AU');
assert.equal(austenderRuntime.domain, 'cost-resource');
assert.equal(austenderRuntime.accessMethod, 'ocds-rest-api');
assert.equal(austenderRuntime.url, 'https://api.tenders.gov.au/ocds/');
assert.equal(austenderRuntime.license, 'CC BY 3.0 AU (Approach to Market materials excluded)');
assert.equal(austenderRuntime.requestIntervalMs, 2000);
assert.equal(austenderRuntime.queryTemplates.maxWindowDays, 1, 'AusTender date searches must remain bounded to one-day windows');
assert.deepEqual(austenderRuntime.queryTemplates.dateSearchFields, ['contractPublished', 'contractStart', 'contractEnd', 'contractLastModified']);

const businessBenefits = byId('ca-business-benefits-finder');
assert.equal(businessBenefits.candidateDiscovery, 'programme-lead-only');
assert.equal(businessBenefits.causalEffectEvidence, false);
assert.equal(businessBenefits.ingestionAllowed, false, 'XLSX source remains gated until workbook schema and parser are validated');
assert.equal(businessBenefits.resourceFormat, 'xlsx');
assert.equal(businessBenefits.resourceUpdatedAt, '2025-07-17');
assert.equal(businessBenefits.license, 'Open Government Licence - Canada');
assert.match(businessBenefits.reuseStatus, /commercial reuse permitted/i);
assert.ok(businessBenefits.resourceUrl.endsWith('.xlsx'));
assert.equal(byId('uk-find-a-grant').candidateDiscovery, 'authorized-interface-only');

console.log('source-catalogue-consistency.test.js: PASS (' + registryIds.length + ' active sources, ' +
  FEDERATED_SOURCE_CANDIDATES.length + ' gated candidates)');
