'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../js/source-registry');
const { FEDERATED_SOURCE_CANDIDATES, federatedSourceCandidates } = require('../js/federated-source-catalogue');

const migrationPath = path.join(__dirname, '..', 'infra/postgres/003_source_catalogue_snapshots.sql');
const sql = fs.readFileSync(migrationPath, 'utf8');
const seed = sql.split('ON CONFLICT (source_id)')[0];
const seedRows = seed.split(/\\r?\\n/).filter(line => /^\\s*\\('[^']+'\\s*,/.test(line));
const seededIds = seedRows.map(line => line.match(/^\\s*\\('([^']+)'/)[1]);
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
  assert.ok(source, `application registry missing ${id}`);
  assert.equal(source.jurisdiction, jurisdiction, `${id} jurisdiction drifted`);
  assert.equal(source.accessMethod, accessMethod, `${id} access method drifted`);
  assert.equal(source.enabled !== false, enabled, `${id} enabled policy drifted`);

  const row = seedRows.find(line => line.includes(`('${id}',`));
  assert.ok(row, `database seed missing row for ${id}`);
  assert.ok(row.includes(`'${jurisdiction}'`), `database jurisdiction drifted for ${id}`);
  assert.ok(row.includes(`'${accessMethod}'`), `database access method drifted for ${id}`);
  assert.ok(row.trimEnd().endsWith(enabled ? 'true),' : 'false),'),
    `database enabled policy drifted for ${id}`);
}

// Federated leads are tracked separately until their adapter and reuse gates pass.
assert.equal(new Set(FEDERATED_SOURCE_CANDIDATES.map(item => item.candidateId)).size,
  FEDERATED_SOURCE_CANDIDATES.length, 'federated candidate IDs must be unique');
assert.ok(FEDERATED_SOURCE_CANDIDATES.length >= 6, 'federated source expansion inventory unexpectedly shrank');
for (const candidate of FEDERATED_SOURCE_CANDIDATES) {
  assert.ok(candidate.discoveryUrl.startsWith('https://'), candidate.candidateId + ' must use an HTTPS discovery URL');
  assert.ok(candidate.roles.length > 0, candidate.candidateId + ' must declare its evidence roles');
  assert.equal(candidate.ingestionAllowed, false, candidate.candidateId + ' must remain gated until adapter and reuse review pass');
  assert.equal(candidate.integrationState === 'adapter-not-implemented' || candidate.integrationState.includes('review') ||
    candidate.integrationState.includes('not-verified') || candidate.integrationState.includes('only'),
    true, candidate.candidateId + ' must declare an explicit integration gate');
  assert.ok(!registryIds.includes(candidate.candidateId), candidate.candidateId + ' must not be treated as an active connector');
}
assert.deepEqual(federatedSourceCandidates({ jurisdiction: 'US', roles: ['problem-outcome'] }).map(item => item.candidateId),
  ['us-epa-envirofacts', 'us-census-qwi'], 'role/jurisdiction filtering must be deterministic');

console.log(`source-catalogue-consistency.test.js: PASS (${registryIds.length} active sources, ${FEDERATED_SOURCE_CANDIDATES.length} gated candidates)`);
