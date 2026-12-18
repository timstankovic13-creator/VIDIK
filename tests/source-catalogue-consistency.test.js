'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../js/source-registry');

const migrationPath = path.join(__dirname, '..', 'infra/postgres/003_source_catalogue_snapshots.sql');
const sql = fs.readFileSync(migrationPath, 'utf8');
const seed = sql.split('ON CONFLICT (source_id)')[0];
const seedRows = seed.split(/\r?\n/).filter(line => /^\s*\('[^']+'\s*,/.test(line));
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
  assert.ok(source, `application registry missing ${id}`);
  assert.equal(source.jurisdiction, jurisdiction, `${id} jurisdiction drifted`);
  assert.equal(source.accessMethod, accessMethod, `${id} access method drifted`);
  assert.equal(source.enabled !== false, enabled, `${id} enabled policy drifted`);

  const row = seedRows.find(line => line.includes(`('${id}',`));
  assert.ok(row, `database seed missing row for ${id}`);
  assert.ok(row.includes(`'${jurisdiction}'`), `database jurisdiction drifted for ${id}`);
  assert.ok(row.includes(`'${accessMethod}'`), `database access method drifted for ${id}`);
  assert.match(row, new RegExp(`, ${enabled ? 'true' : 'false'}\\\\),?$`),
    `database enabled policy drifted for ${id}`);
}

console.log(`source-catalogue-consistency.test.js: PASS (${registryIds.length} sources)`);
