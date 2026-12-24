'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATION_FILES = Object.freeze([
  '001_vidik_core.sql',
  // 002_tenant-integrity-hardening.sql is a one-time legacy migration that aborts
  // when audit events already exist. 001 is the canonical hardened baseline.
  '003_source_catalogue_snapshots.sql',
  '004_semantic_scholar_source.sql',
  '005_research_provider_licensing.sql',
  '006_au_dewr_apprenticeship_source.sql',
  '007_campbell_review_source_runtime.sql',
  '008_experiment_society_civic_registry.sql'
]);

function databaseConfigured() {
  return typeof process.env.VIDIK_DATABASE_URL === 'string' &&
    /^postgres(?:ql)?:\/\//i.test(process.env.VIDIK_DATABASE_URL);
}

function databaseSslConfig() {
  if (!databaseConfigured()) return false;
  const url = process.env.VIDIK_DATABASE_URL;
  const match = url.match(/[?&]sslmode=([^&]+)/i);
  if (!match) return false;
  const mode = decodeURIComponent(match[1]).toLowerCase();
  if (mode === 'disable') return false;
  if (mode === 'verify-ca' || mode === 'verify-full') return { rejectUnauthorized: true };
  return { rejectUnauthorized: false };
}

async function applyMigrations(client, options = {}) {
  if (!client || typeof client.query !== 'function') {
    throw new Error('migration-database-client-required');
  }
  const schemaDirectory = options.schemaDirectory || path.resolve(__dirname, '..', 'infra', 'postgres');
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.vidik_schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const applied = [];
  const skipped = [];
  for (const file of MIGRATION_FILES) {
    const existing = await client.query(
      'SELECT version FROM public.vidik_schema_migrations WHERE version = $1',
      [file]
    );
    if (existing.rows && existing.rows.length) {
      skipped.push(file);
      continue;
    }

    const sql = fs.readFileSync(path.join(schemaDirectory, file), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query(
        'INSERT INTO public.vidik_schema_migrations (version) VALUES ($1)',
        [file]
      );
      await client.query('COMMIT');
      applied.push(file);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      error.message = 'migration-failed:' + file + ':' + error.message;
      throw error;
    }
  }
  return { applied, skipped };
}

function loadPostgres() {
  try { return require('pg'); }
  catch { throw new Error('The pg package is required for staging database migrations. Run npm install pg.'); }
}

async function main() {
  if (!databaseConfigured()) {
    console.log('VIDIK_DATABASE_URL is not configured; skipping staging migrations.');
    return;
  }
  const { Pool } = loadPostgres();
  const pool = new Pool({
    connectionString: process.env.VIDIK_DATABASE_URL,
    ssl: databaseSslConfig(),
    max: 1,
    connectionTimeoutMillis: 10000
  });
  const client = await pool.connect();
  try {
    const status = await applyMigrations(client);
    console.log('VIDIK staging migrations:', JSON.stringify(status));
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('VIDIK staging migration failed:', error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = { MIGRATION_FILES, applyMigrations, databaseConfigured, databaseSslConfig };
