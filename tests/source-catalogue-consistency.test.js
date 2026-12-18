'use strict';

// Static drift guard: the application registry and PostgreSQL seed migration must
// describe the same source identities. This catches additions/removals that would
// otherwise leave runtime selection and persisted governance out of sync.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../js/source-registry');

const migrationPath = path.join(__dirname, '..', 'infra/postgres/003_source_catalogue_snapshots.sql');
const sql = fs.readFileSync(migrationPath, 'utf8');
const seed = sql.split('ON CONFLICT (source_id)')[0];
const seededIds = [...seed.matchAll(/^\s*\('([^']+)'\s*,/gm)].map(match => match[1]);
const registryIds = SOURCE_REGISTRY.map(source => source.sourceId);

assert.equal(new Set(registryIds).size, registryIds.length, 'application source IDs must be unique');
assert.equal(new Set(seededIds).size, seededIds.length, 'database seed source IDs must be unique');
assert.deepEqual(
  [...seededIds].sort(),
  [...registryIds].sort(),
  'PostgreSQL source catalogue seed and application registry must contain identical source IDs'
);

// Critical provider governance must remain aligned in both representations.
for (const [id, expectedJurisdiction, expectedAccess, expectedEnabled] of [
  ['core-works', 'international', 'core-v3-works-search-api', true],
  ['pubmed-eutils', 'international', 'eutils-api', true],
  ['semantic-scholar-papers', 'international', 'paper-search-api', false],
  ['au-open-data-program-discovery', 'AU', 'ckan-action-api', false]
]) {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === id);
  assert.ok(source, `application registry missing ${id}`);
  assert.equal(source.jurisdiction, expectedJurisdiction, `${id} jurisdiction drifted`);
  assert.equal(source.accessMethod, expectedAccess, `${id} access method drifted`);
  assert.equal(source.enabled !== false, expectedEnabled, `${id} enabled policy drifted`);

  const rowStart = seed.indexOf(`('${id}',`);
  assert.notEqual(rowStart, -1, `database seed missing row for ${id}`);
  const row = seed.slice(rowStart + id.length + 3);
  const firstRow = row.split(/\n\s*,\s*\(/, 1)[0];
  assert.ok(firstRow.includes(`'${expectedJurisdiction}'`), `database jurisdiction drifted for ${id}`);
  assert.ok(firstRow.includes(`'${expectedAccess}'`), `database access method drifted for ${id}`);
  assert.match(firstRow, new RegExp(`, ${expectedEnabled ? 'true' : 'false'}\\)\\s*,?$`), `database enabled policy drifted for ${id}`);

// Static drift guard: the application registry and PostgreSQL seed migration must
// describe the same source identities. This catches additions/removals that would
// otherwise leave runtime selection and persisted governance out of sync.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_REGISTRY } = require('../js/source-registry');

const migrationPath = path.join(__dirname, '..', 'infra/postgres/003_source_catalogue_snapshots.sql');
const sql = fs.readFileSync(migrationPath, 'utf8');
const seed = sql.split('ON CONFLICT (source_id)')[0];
const seededIds = [...seed.matchAll(/^\s*\('([^']+)'\s*,/gm)].map(match => match[1]);
const registryIds = SOURCE_REGISTRY.map(source => source.sourceId);

assert.equal(new Set(registryIds).size, registryIds.length, 'application source IDs must be unique');
assert.equal(new Set(seededIds).size, seededIds.length, 'database seed source IDs must be unique');
assert.deepEqual(
  [...seededIds].sort(),
  [...registryIds].sort(),
  'PostgreSQL source catalogue seed and application registry must contain identical source IDs'
);

// Critical provider governance must remain aligned in both representations.
for (const [id, expectedJurisdiction, expectedAccess, expectedEnabled] of [
  ['core-works', 'international', 'core-v3-works-search-api', true],
  ['pubmed-eutils', 'international', 'eutils-api', true],
  ['semantic-scholar-papers', 'international', 'paper-search-api', false],
  ['au-open-data-program-discovery', 'AU', 'ckan-action-api', false]
]) {
  const source = SOURCE_REGISTRY.find(item => item.sourceId === id);
  assert.ok(source, `application registry missing ${id}`);
  assert.equal(source.jurisdiction, expectedJurisdiction, `${id} jurisdiction drifted`);
  assert.equal(source.accessMethod, expectedAccess, `${id} access method drifted`);
  assert.equal(source.enabled !== false, expectedEnabled, `${id} enabled policy drifted`);

  const rowStart = seed.indexOf(`('${id}',`);
  assert.notEqual(rowStart, -1, `database seed missing row for ${id}`);
  const row = seed.slice(rowStart + id.length + 3);
  const firstRow = row.split(/\n\s*,\s*\(/, 1)[0];
  assert.ok(firstRow.includes(`'${expectedJurisdiction}'`), `database jurisdiction drifted for ${id}`);
  assert.ok(firstRow.includes(`'${expectedAccess}'`), `database access method drifted for ${id}`);
  assert.match(firstRow, ), `database enabled policy drifted for ${id}`);
}

console.log(`source-catalogue-consistency.test.js: PASS (${registryIds.length} sources)`);
