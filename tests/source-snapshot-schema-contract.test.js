'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sql = fs.readFileSync(path.join(__dirname, '..', 'infra/postgres/003_source_catalogue_snapshots.sql'), 'utf8');
const semanticScholarMigration = fs.readFileSync(path.join(__dirname, '..', 'infra/postgres/004_semantic_scholar_source.sql'), 'utf8');
const researchProviderMigration = fs.readFileSync(path.join(__dirname, '..', 'infra/postgres/005_research_provider_licensing.sql'), 'utf8');

function section(name, pattern, message) {
  assert.match(sql, pattern, message || name);
}

section('catalogue capabilities', /CREATE TABLE IF NOT EXISTS vidik_source_catalogue[\s\S]*capability_classes text\[\][\s\S]*query_templates jsonb[\s\S]*rate_limit_min_interval_ms[\s\S]*fallback_source_ids/);
assert.ok(sql.includes("auth_reference IS NULL OR auth_reference !~* '(secret|token|password|api[_-]?key)="), 'authentication references must never contain secret values');
section('tenant usage bounds', /max_bytes bigint[\s\S]*max_snapshot_bytes bigint[\s\S]*CHECK \(used_bytes <= max_bytes\)/);
section('tenant-composite snapshot key', /PRIMARY KEY \(tenant_id, id\)[\s\S]*FOREIGN KEY \(tenant_id\) REFERENCES vidik_tenants/);
section('explicit acquisition failure taxonomy', /'rate-limited','quota-exhausted','upstream-5xx'[\s\S]*'transport','timeout','parse-failure'/);
section('payload is independently bounded', /CHECK \(octet_length\(compressed_payload\) <= 2097152\)/);
section('payload uses tenant-composite foreign key', /FOREIGN KEY \(tenant_id, snapshot_id\)[\s\S]*REFERENCES public\.vidik_source_snapshots\(tenant_id, id\)/);
section('all tenant tables force RLS', /ALTER TABLE public\.vidik_tenant_snapshot_usage FORCE ROW LEVEL SECURITY[\s\S]*ALTER TABLE public\.vidik_source_snapshots FORCE ROW LEVEL SECURITY[\s\S]*ALTER TABLE public\.vidik_source_snapshot_payloads FORCE ROW LEVEL SECURITY/);
section('quota function is explicit and idempotent', /FUNCTION vidik_store_source_snapshot_payload[\s\S]*vidik-snapshot-payload-hash-mismatch[\s\S]*vidik-snapshot-idempotency-conflict[\s\S]*RETURN false/);
section('quota writes are privileged and search-path pinned', /FUNCTION vidik_store_source_snapshot_payload[\s\S]*SECURITY DEFINER[\s\S]*SET search_path = pg_catalog, public/);
assert.match(sql, /REVOKE ALL ON FUNCTION public\.vidik_store_source_snapshot_payload\(uuid, bytea, text\) FROM PUBLIC/);
assert.match(sql, /REVOKE ALL ON FUNCTION public\.vidik_release_source_snapshot_payload_quota\(\) FROM PUBLIC/);
section('quota exhaustion preserves metadata', /SET payload_state = 'metadata-only'[\s\S]*RETURN false/);
section('retention releases quota', /FUNCTION vidik_release_source_snapshot_payload_quota[\s\S]*OLD\.compressed_bytes[\s\S]*CREATE TRIGGER vidik_snapshot_payload_quota_release/);

assert.ok(sql.includes("'au-austender-ocds'"), 'AusTender must be seeded into the database catalogue');
assert.ok(sql.includes("'https://api.tenders.gov.au'"), 'AusTender endpoint origin must match the runtime registry');
assert.ok(sql.includes('"maxWindowDays":1'), 'AusTender query windows must remain bounded to one day');
assert.ok(sql.includes("'CC BY 3.0 AU (Approach to Market materials excluded)'"), 'AusTender licence scope must preserve the ATM exclusion');
assert.ok(sql.includes("'sa-open-data-program-discovery'"), 'South Australian catalogue must be seeded');
assert.ok(sql.includes("'vic-open-data-program-discovery'"), 'Victorian catalogue must be seeded');
assert.ok(sql.includes("'au-open-data-program-discovery'") && sql.includes("'au-data-gov', 'respect', false)"), 'unavailable Australian federal catalogue must be disabled');
assert.match(sql, /\('openalex-works',[\s\S]*?'public', NULL, 1000, 'openalex'/, 'OpenAlex must be seeded as public with an optional key kept out of the catalogue');

const { SOURCE_REGISTRY } = require('../js/source-registry');
const coreRuntime = SOURCE_REGISTRY.find(source => source.sourceId === 'core-works');
const pubmedRuntime = SOURCE_REGISTRY.find(source => source.sourceId === 'pubmed-eutils');
assert.ok(coreRuntime && pubmedRuntime, 'CORE and PubMed must both exist in the runtime registry');
assert.equal(coreRuntime.jurisdiction, 'international');
assert.equal(coreRuntime.domain, 'causal-evidence');
assert.equal(coreRuntime.accessMethod, 'core-v3-works-search-api');
assert.equal(coreRuntime.url, 'https://api.core.ac.uk/v3/search/works/');
assert.equal(coreRuntime.requestIntervalMs, 2000);
assert.match(coreRuntime.licensePolicy, /commercial-approval-required/i);
const coreSeed = sql.split('\n').find(line => line.includes("('core-works',"));
assert.ok(coreSeed, 'CORE must be seeded in the PostgreSQL source catalogue');
for (const value of ["'international'", "'causal-evidence'", "'core-v3-works-search-api'", "'https://api.core.ac.uk'", "'api-key', 'env:CORE_API_KEY', 2000, 'core', 'respect', true"]) {
  assert.ok(coreSeed.includes(value), `CORE database seed missing runtime contract value: ${value}`);
}
assert.equal(pubmedRuntime.jurisdiction, 'international');
assert.equal(pubmedRuntime.domain, 'causal-evidence');
assert.equal(pubmedRuntime.accessMethod, 'eutils-api');
assert.equal(pubmedRuntime.url, 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=');
assert.equal(pubmedRuntime.requestIntervalMs, 1000);
assert.match(pubmedRuntime.licensePolicy, /NLM\/record-level reuse terms/i);
const pubmedSeed = sql.split('\n').find(line => line.includes("('pubmed-eutils',"));
assert.ok(pubmedSeed, 'PubMed must be seeded in the PostgreSQL source catalogue');
for (const value of ["'international'", "'causal-evidence'", "'eutils-api'", "'https://eutils.ncbi.nlm.nih.gov'", "'public bibliographic metadata; abstracts subject to NLM/record-level reuse terms'", "'public', NULL, 1000, 'pubmed', 'respect', true"]) {
  assert.ok(pubmedSeed.includes(value), `PubMed database seed missing runtime contract value: ${value}`);
}

assert.ok(semanticScholarMigration.includes("'semantic-scholar-papers'"), 'Semantic Scholar source ID must be seeded');
assert.ok(semanticScholarMigration.includes("'https://api.semanticscholar.org'"), 'Semantic Scholar endpoint origin must be seeded');
assert.ok(semanticScholarMigration.includes("'Default API terms are non-commercial; disabled pending expanded commercial license'"), 'Semantic Scholar licence restriction must be explicit');
assert.ok(semanticScholarMigration.includes("'public', NULL, 1000, 'semantic-scholar', 'respect', false"), 'Semantic Scholar must remain disabled until commercial use is licensed');
assert.ok(sql.includes("'us-open-data-program-discovery'") && sql.includes("'env:DATAGOV_API_KEY'"), 'Data.gov secret reference must be seeded without storing the secret');

assert.ok(researchProviderMigration.includes("'openaire-graph'"), 'OpenAIRE licence/rate-limit migration must update existing catalogues');
assert.ok(researchProviderMigration.includes('rate_limit_min_interval_ms = 60000'), 'OpenAIRE unauthenticated rate limit must be enforced in the database catalogue');
assert.ok(researchProviderMigration.includes('CC-BY OpenAIRE metadata'), 'OpenAIRE attribution terms must be recorded');
assert.ok(researchProviderMigration.includes('CC0 bibliographic metadata'), 'Crossref bibliographic metadata reuse must be recorded separately from abstracts');

const dewrMigration = fs.readFileSync(path.join(__dirname, '..', 'infra/postgres/006_au_dewr_apprenticeship_source.sql'), 'utf8');
const civicRegistryMigration = fs.readFileSync(path.join(__dirname, '..', 'infra/postgres/008_experiment_society_civic_registry.sql'), 'utf8');
const catalogueSeedSql = [sql, semanticScholarMigration, researchProviderMigration, dewrMigration, civicRegistryMigration].join('\n');
for (const source of SOURCE_REGISTRY) {
  const escapedId = source.sourceId;
  const seed = catalogueSeedSql.match(new RegExp(`\\('${escapedId}',([\\s\\S]*?)\\)(?:,|\\s*ON CONFLICT)`));
  assert.ok(seed, `database catalogue is missing runtime source ${source.sourceId}`);
  const row = seed[0];
  assert.ok(row.includes(`'${source.jurisdiction}'`), `database jurisdiction drift for ${source.sourceId}`);
  assert.ok(row.includes(`'${source.provider}'`), `database provider drift for ${source.sourceId}`);
  assert.ok(row.includes(`'${source.domain}'`), `database domain drift for ${source.sourceId}`);
  assert.ok(row.includes(`'${source.accessMethod}'`), `database access-method drift for ${source.sourceId}`);
  assert.ok(row.includes(`'${new URL(source.url).origin}'`), `database endpoint-origin drift for ${source.sourceId}`);
}

console.log('source-snapshot-schema-contract.test.js: PASS');

