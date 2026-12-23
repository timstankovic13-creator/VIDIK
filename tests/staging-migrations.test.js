'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { MIGRATION_FILES, applyMigrations } = require('../staging/migrate');

test('staging migration manifest applies canonical baseline and governed catalogue migrations, not legacy 002', () => {
  assert.deepEqual(MIGRATION_FILES, [
    '001_vidik_core.sql',
    '003_source_catalogue_snapshots.sql',
    '004_semantic_scholar_source.sql',
    '005_research_provider_licensing.sql',
    '006_au_dewr_apprenticeship_source.sql',
    '007_campbell_review_source_runtime.sql',
    '008_experiment_society_civic_registry.sql'
  ]);
  assert.equal(MIGRATION_FILES.includes('002_tenant-integrity-hardening.sql'), false);
});

test('staging migration runner records each migration transactionally and skips applied versions', async () => {
  const appliedVersions = new Set();
  const statements = [];
  const client = {
    async query(sql, params = []) {
      statements.push(String(sql));
      if (String(sql).startsWith('SELECT version FROM public.vidik_schema_migrations')) {
        return { rows: appliedVersions.has(params[0]) ? [{ version: params[0] }] : [] };
      }
      if (String(sql).startsWith('INSERT INTO public.vidik_schema_migrations')) {
        appliedVersions.add(params[0]);
        return { rows: [] };
      }
      return { rows: [] };
    }
  };
  const first = await applyMigrations(client);
  assert.deepEqual(first.applied, [...MIGRATION_FILES]);
  assert.deepEqual(first.skipped, []);
  assert.equal(appliedVersions.size, MIGRATION_FILES.length);
  assert.ok(statements.some(sql => sql.includes('CREATE TABLE IF NOT EXISTS vidik_source_catalogue')));
  assert.ok(statements.some(sql => sql.includes('vidik_source_snapshots')));
  assert.ok(statements.some(sql => sql.includes('rate_limit_min_interval_ms = 1500')));
  assert.ok(statements.some(sql => sql.includes("supported_formats = ARRAY['json','html']")));
  assert.ok(statements.some(sql => sql.includes('CC BY 4.0')));
  assert.ok(statements.some(sql => sql.includes('civic-experiment-registry-runtime-catalogue-contract-missing')));
  assert.ok(statements.includes('BEGIN'));
  assert.ok(statements.includes('COMMIT'));
  const countAfterFirst = statements.length;
  const second = await applyMigrations(client);
  assert.deepEqual(second.applied, []);
  assert.deepEqual(second.skipped, [...MIGRATION_FILES]);
  assert.ok(statements.length > countAfterFirst, 'second run still verifies tracking state');
});
