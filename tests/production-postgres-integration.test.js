'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { Client, Pool } = require('pg');
const { createManagedPersistence, withTenantTransaction, sha256 } = require('../scripts/managed-persistence');
const { SOURCE_REGISTRY } = require('../js/source-registry');
const coreRuntime = SOURCE_REGISTRY.find(source => source.sourceId === 'core-works');
const pubmedRuntime = SOURCE_REGISTRY.find(source => source.sourceId === 'pubmed-eutils');
const openAireRuntime = SOURCE_REGISTRY.find(source => source.sourceId === 'openaire-graph');

const DATABASE_URL = process.env.VIDIK_TEST_DATABASE_URL;
const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const APP_ROLE = 'vidik_app_acceptance';
const APP_PASSWORD = 'vidik_acceptance_password';
const IDENTITY_A = Object.freeze({ verified: true, sub: 'acceptance-user-a', tenant_id: TENANT_A, role: 'operator', iss: 'https://issuer.example.test', aud: 'vidik' });
const IDENTITY_B = Object.freeze({ verified: true, sub: 'acceptance-user-b', tenant_id: TENANT_B, role: 'operator', iss: 'https://issuer.example.test', aud: 'vidik' });

const PG_QUERY_TIMEOUT_MS = 5000;
const PG_CONNECTION_TIMEOUT_MS = 5000;

function requireDatabase() {
  if (!DATABASE_URL) throw new Error('VIDIK_TEST_DATABASE_URL is required for real PostgreSQL acceptance');
}

function pgOptions(connectionString) {
  return {
    connectionString,
    connectionTimeoutMillis: PG_CONNECTION_TIMEOUT_MS,
    statement_timeout: PG_QUERY_TIMEOUT_MS,
  };
}

async function adminClient() {
  const client = new Client(pgOptions(DATABASE_URL));
  await client.connect();
  return client;
}

async function setupDatabase(admin) {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'infra', 'postgres', '001_vidik_core.sql'), 'utf8');
  const snapshots = fs.readFileSync(path.join(__dirname, '..', 'infra', 'postgres', '003_source_catalogue_snapshots.sql'), 'utf8');
  const dewrSource = fs.readFileSync(path.join(__dirname, '..', 'infra', 'postgres', '006_au_dewr_apprenticeship_source.sql'), 'utf8');
  await admin.query(schema);
  await admin.query(snapshots);
  await admin.query(dewrSource);
  await admin.query(`DROP ROLE IF EXISTS ${APP_ROLE}`);
  await admin.query(`CREATE ROLE ${APP_ROLE} LOGIN PASSWORD '${APP_PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);
  await admin.query(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`);
  await admin.query(`GRANT SELECT, INSERT ON vidik_tenants TO ${APP_ROLE}`);
  await admin.query(`GRANT SELECT ON vidik_source_catalogue TO ${APP_ROLE}`);
  await admin.query(`GRANT SELECT ON vidik_tenant_snapshot_usage TO ${APP_ROLE}`);
  await admin.query(`GRANT SELECT ON vidik_source_snapshots TO ${APP_ROLE}`);
  await admin.query(`GRANT INSERT (source_id, query_template_id, query_fingerprint, request_fingerprint, retrieval_status, http_status, retrieved_at, content_sha256, content_type, uncompressed_bytes, record_count, parser_version, adapter_version, evidence_state, rejection_reason, expires_at) ON vidik_source_snapshots TO ${APP_ROLE}`);
  await admin.query(`GRANT SELECT, DELETE ON vidik_source_snapshot_payloads TO ${APP_ROLE}`);
  await admin.query(`GRANT EXECUTE ON FUNCTION vidik_store_source_snapshot_payload(uuid, bytea, text) TO ${APP_ROLE}`);
  await admin.query(`GRANT SELECT, INSERT ON vidik_decisions, vidik_outcomes TO ${APP_ROLE}`);
  // appendAudit uses SELECT ... FOR UPDATE to serialize the per-tenant hash chain.
  // UPDATE is required for that row-locking operation; the database trigger still
  // rejects every actual UPDATE, preserving append-only semantics.
  await admin.query(`GRANT SELECT, INSERT, UPDATE ON vidik_audit_events TO ${APP_ROLE}`);
  await admin.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}`);
  await admin.query('INSERT INTO vidik_tenants (id, name) VALUES ($1, $2), ($3, $4) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name', [TENANT_A, 'Acceptance Tenant A', TENANT_B, 'Acceptance Tenant B']);
  await admin.query(`INSERT INTO vidik_source_catalogue (source_id, provider, jurisdiction, domain, capability_classes, access_method, endpoint_origin, adapter_version, concurrency_group, enabled) VALUES ('acceptance-source', 'Acceptance Provider', 'CA', 'intervention-universe', ARRAY['intervention-inventory'], 'json-api', 'https://example.test', '1', 'acceptance-provider', false) ON CONFLICT (source_id) DO NOTHING`);
}

async function cleanupDatabase(admin) {
  // Teardown must remain safe even when setup aborts before all tables are created.
  // This matters because the cleanup path must report the real setup failure rather
  // than replacing it with a misleading "relation does not exist" error.
  await admin.query('DROP TABLE IF EXISTS vidik_source_snapshot_payloads, vidik_source_snapshots, vidik_tenant_snapshot_usage, vidik_source_catalogue, vidik_audit_events, vidik_outcomes, vidik_decisions, vidik_tenants CASCADE');
  // Remove all privileges owned by the acceptance role before dropping it.
  // PostgreSQL otherwise refuses DROP ROLE when table/schema ACL entries remain.
  await admin.query(`DROP OWNED BY ${APP_ROLE}`);
  await admin.query(`DROP ROLE IF EXISTS ${APP_ROLE}`);
}

test('real PostgreSQL acceptance proves tenant binding, RLS, lifecycle persistence, and audit integrity', { timeout: 30000 }, async () => {
  requireDatabase();
  const admin = await adminClient();
  let pool;
  try {
    await setupDatabase(admin);
    const parsed = new URL(DATABASE_URL);
    const appDatabaseUrl = `postgresql://${APP_ROLE}:${APP_PASSWORD}@${parsed.hostname}:${parsed.port || 5432}${parsed.pathname}`;
    pool = new Pool(pgOptions(appDatabaseUrl));

    const a = createManagedPersistence({ pool, identity: IDENTITY_A });
    const b = createManagedPersistence({ pool, identity: IDENTITY_B });

    const decisionA = await a.createDecision({ decisionKey: 'acceptance-lifecycle-a', payload: { recommendation: 'option-a', tenant_id: TENANT_B } });
    assert.equal(decisionA.tenant_id, TENANT_A, 'tenant must come from verified identity, never the payload');
    assert.equal((await a.getDecision('acceptance-lifecycle-a')).tenant_id, TENANT_A);
    assert.equal(await b.getDecision('acceptance-lifecycle-a'), null, 'tenant B must not read tenant A decisions');

    const decisionB = await b.createDecision({ decisionKey: 'acceptance-lifecycle-b', payload: { recommendation: 'option-b' } });
    assert.equal(decisionB.tenant_id, TENANT_B);

    const fingerprint = 'a'.repeat(64);
    const rawSnapshotPayload = Buffer.from('accepted evidence snapshot');
    const rawSnapshotContentHash = crypto.createHash('sha256').update(rawSnapshotPayload).digest('hex');
    const snapshotA = await withTenantTransaction(pool, IDENTITY_A, async client => {
      const result = await client.query(
        `INSERT INTO vidik_source_snapshots
          (source_id, query_fingerprint, request_fingerprint, retrieval_status, http_status,
           retrieved_at, content_sha256, uncompressed_bytes, record_count, adapter_version)
         VALUES ('acceptance-source', $1, $2, 'success', 200, now(), $3, $4, 1, '1')
         RETURNING id`,
        [fingerprint, fingerprint, rawSnapshotContentHash, rawSnapshotPayload.length]
      );
      return result.rows[0];
    });
    await assert.rejects(
      () => withTenantTransaction(pool, IDENTITY_A, client => client.query(
        `INSERT INTO vidik_source_snapshots
          (source_id, query_fingerprint, request_fingerprint, retrieval_status, retrieved_at, adapter_version, payload_state)
         VALUES ('acceptance-source', $1, $2, 'success', now(), '1', 'compressed')`,
        ['f'.repeat(64), 'f'.repeat(64)]
      )),
      /permission denied/,
      'application role must not forge compressed payload state on metadata insert'
    );
    const compressedPayload = gzipSync(rawSnapshotPayload);
    const compressedHash = crypto.createHash('sha256').update(compressedPayload).digest('hex');
    await assert.rejects(
      () => withTenantTransaction(pool, IDENTITY_A, client => client.query(
        'UPDATE vidik_tenant_snapshot_usage SET used_bytes = 0 WHERE tenant_id = $1', [TENANT_A]
      )),
      /permission denied/,
      'application role must not be able to rewrite quota accounting'
    );
    await assert.rejects(
      () => withTenantTransaction(pool, IDENTITY_A, client => client.query(
        'INSERT INTO vidik_source_snapshot_payloads (tenant_id, snapshot_id, compressed_payload, compressed_sha256) VALUES ($1, $2, $3, $4)',
        [TENANT_A, snapshotA.id, compressedPayload, compressedHash]
      )),
      /permission denied/,
      'application role must not bypass the quota-controlled payload function'
    );
    const storePayload = () => withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT vidik_store_source_snapshot_payload($1, $2, $3) AS stored', [snapshotA.id, compressedPayload, compressedHash])).rows[0].stored
    );
    assert.equal(await storePayload(), true, 'tenant A should store a bounded, hash-verified payload');
    assert.equal(await storePayload(), true, 'replaying the same snapshot payload must be idempotent');
    const snapshotPersistence = createManagedPersistence({ pool, identity: IDENTITY_A });
    const snapshotPayloadRead = await snapshotPersistence.getSourceSnapshotPayload(snapshotA.id);
    assert.equal(snapshotPayloadRead.stored, true, 'tenant A must read back its stored payload');
    assert.deepEqual(snapshotPayloadRead.payload, Buffer.from('accepted evidence snapshot'), 'payload read-back must verify and reproduce original bytes');
    const tenantBPayloadRead = await b.getSourceSnapshotPayload(snapshotA.id);
    assert.equal(tenantBPayloadRead, null, 'tenant B must not read tenant A snapshot payload bytes');

    const usageAfterStore = await withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT used_bytes FROM vidik_tenant_snapshot_usage WHERE tenant_id = $1', [TENANT_A])).rows[0].used_bytes
    );
    assert.equal(Number(usageAfterStore), compressedPayload.length, 'idempotent retry must not double-count quota');
    const crossTenantSnapshots = await withTenantTransaction(pool, IDENTITY_B, async client =>
      (await client.query('SELECT id FROM vidik_source_snapshots WHERE id = $1', [snapshotA.id])).rows
    );
    assert.equal(crossTenantSnapshots.length, 0, 'tenant B must not read tenant A snapshots');

    await admin.query('UPDATE vidik_tenant_snapshot_usage SET max_bytes = used_bytes WHERE tenant_id = $1', [TENANT_A]);
    const snapshotOverQuota = await withTenantTransaction(pool, IDENTITY_A, async client => {
      const result = await client.query(
        `INSERT INTO vidik_source_snapshots
          (source_id, query_fingerprint, request_fingerprint, retrieval_status, http_status,
           retrieved_at, adapter_version)
         VALUES ('acceptance-source', $1, $2, 'success', 200, now(), '1')
         RETURNING id`,
        ['b'.repeat(64), 'b'.repeat(64)]
      );
      return result.rows[0];
    });
    const quotaResult = await withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT vidik_store_source_snapshot_payload($1, $2, $3) AS stored', [snapshotOverQuota.id, compressedPayload, compressedHash])).rows[0].stored
    );
    assert.equal(quotaResult, false, 'tenant quota exhaustion must reject only the raw payload');
    const metadataOnly = await withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT payload_state FROM vidik_source_snapshots WHERE id = $1', [snapshotOverQuota.id])).rows[0].payload_state
    );
    assert.equal(metadataOnly, 'metadata-only', 'quota exhaustion must preserve provenance metadata');
    await assert.rejects(
      () => withTenantTransaction(pool, IDENTITY_A, async client =>
        client.query('SELECT vidik_store_source_snapshot_payload($1, $2, $3)', [snapshotA.id, compressedPayload, '0'.repeat(64)])
      ),
      /vidik-snapshot-payload-hash-mismatch/,
      'payload hash mismatch must fail closed'
    );
    await withTenantTransaction(pool, IDENTITY_A, async client => {
      await client.query('DELETE FROM vidik_source_snapshot_payloads WHERE snapshot_id = $1', [snapshotA.id]);
    });
    const usageAfterRetention = await withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT used_bytes FROM vidik_tenant_snapshot_usage WHERE tenant_id = $1', [TENANT_A])).rows[0].used_bytes
    );
    assert.equal(Number(usageAfterRetention), 0, 'payload retention must release tenant quota');
    const retainedMetadata = await withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT payload_state FROM vidik_source_snapshots WHERE id = $1', [snapshotA.id])).rows[0].payload_state
    );
    assert.equal(retainedMetadata, 'metadata-only', 'retention must preserve snapshot metadata and correct its payload state');

    // Earlier quota-exhaustion coverage intentionally lowers tenant A's limit to 32 bytes.
    // Restore the production defaults before exercising the new runtime persistence API.
    await admin.query(
      'UPDATE vidik_tenant_snapshot_usage SET max_bytes = $1, max_snapshot_bytes = $2 WHERE tenant_id = $3',
      [67108864, 2097152, TENANT_A]
    );
    const snapshotStore = createManagedPersistence({ pool, identity: IDENTITY_A });
    const catalogueCheck = await snapshotStore.verifySourceCatalogue();
    assert.equal(catalogueCheck.consistent, true, JSON.stringify(catalogueCheck));
    assert.equal(catalogueCheck.expectedCount, SOURCE_REGISTRY.filter(source => source.enabled !== false).length, 'catalogue verification must cover every enabled runtime source');

    const providerRows = await admin.query(
      `SELECT source_id, jurisdiction, domain, access_method, endpoint_origin, license,
              auth_requirement, auth_reference, rate_limit_min_interval_ms, enabled
       FROM vidik_source_catalogue
       WHERE source_id IN ('core-works', 'pubmed-eutils', 'openaire-graph')
       ORDER BY source_id`
    );
    assert.equal(providerRows.rows.length, 3, 'live PostgreSQL migration must persist CORE, PubMed and OpenAIRE catalogue records');
    const coreRow = providerRows.rows.find(row => row.source_id === 'core-works');
    assert.ok(coreRow, 'CORE catalogue row must exist in PostgreSQL');
    assert.equal(coreRow.jurisdiction, 'international');
    assert.equal(coreRow.domain, 'causal-evidence');
    assert.equal(coreRow.access_method, 'core-v3-works-search-api');
    assert.equal(coreRow.endpoint_origin, 'https://api.core.ac.uk');
    assert.equal(coreRow.license, coreRuntime.licensePolicy, 'CORE persisted reuse policy must exactly match the runtime registry');
    assert.equal(coreRow.auth_requirement, 'api-key');
    assert.equal(coreRow.auth_reference, 'env:CORE_API_KEY');
    assert.equal(Number(coreRow.rate_limit_min_interval_ms), 2000);
    assert.equal(coreRow.enabled, true);
    const pubmedRow = providerRows.rows.find(row => row.source_id === 'pubmed-eutils');
    assert.ok(pubmedRow, 'PubMed catalogue row must exist in PostgreSQL');
    assert.equal(pubmedRow.jurisdiction, 'international');
    assert.equal(pubmedRow.domain, 'causal-evidence');
    assert.equal(pubmedRow.access_method, 'eutils-api');
    assert.equal(pubmedRow.endpoint_origin, 'https://eutils.ncbi.nlm.nih.gov');
    assert.equal(pubmedRow.license, pubmedRuntime.licensePolicy, 'PubMed persisted reuse policy must exactly match the runtime registry');
    assert.equal(pubmedRow.auth_requirement, 'public');
    assert.equal(pubmedRow.auth_reference, null);
    assert.equal(Number(pubmedRow.rate_limit_min_interval_ms), 1000);
    assert.equal(pubmedRow.enabled, true);
    const openAireRow = providerRows.rows.find(row => row.source_id === 'openaire-graph');
    assert.ok(openAireRow, 'OpenAIRE catalogue row must exist in PostgreSQL');
    assert.equal(openAireRow.access_method, openAireRuntime.accessMethod);
    assert.equal(openAireRow.endpoint_origin, 'https://api.openaire.eu');
    assert.equal(Number(openAireRow.rate_limit_min_interval_ms), 60000);
    assert.equal(openAireRow.enabled, true);

    const persistedSnapshot = await snapshotStore.storeSourceSnapshot({
      sourceId: 'au-austender-ocds', queryTemplateId: 'austender-contract-published-v1',
      queryFingerprint: 'c'.repeat(64), requestFingerprint: 'd'.repeat(64),
      retrievalStatus: 'success', httpStatus: 200, retrievedAt: '2026-12-15T00:00:00Z',
      adapterVersion: '1', contentType: 'application/json',
      payload: Buffer.from(JSON.stringify({ releases: [{ id: 'CN-ACCEPTANCE' }] })),
      expiresAt: '2027-01-15T00:00:00Z'
    });
    assert.equal(persistedSnapshot.payloadStored, true, 'runtime persistence must save compressed payload through quota control');
    const readBackSnapshot = await snapshotStore.getSourceSnapshot(persistedSnapshot.snapshot.id);
    assert.equal(readBackSnapshot.source_id, 'au-austender-ocds');
    assert.equal(readBackSnapshot.payload_state, 'compressed');
    const expiredPayloads = await snapshotStore.releaseExpiredSourceSnapshotPayloads({ now: '2027-02-01T00:00:00Z' });
    assert.equal(expiredPayloads.deletedPayloads, 1, 'tenant-scoped retention API must remove expired payloads');
    assert.equal((await snapshotStore.getSourceSnapshot(persistedSnapshot.snapshot.id)).payload_state, 'metadata-only');

    // Force the quota-controlled payload insert to fail after metadata creation.
    // The enclosing persistence transaction must roll back both metadata and usage,
    // and a subsequent retry must succeed once the transient storage failure clears.
    await admin.query(
      "CREATE OR REPLACE FUNCTION public.vidik_acceptance_reject_snapshot_payload() " +
      "RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''acceptance-snapshot-payload-write-failed''; END;'"
    );
    await admin.query('DROP TRIGGER IF EXISTS vidik_acceptance_reject_snapshot_payload ON vidik_source_snapshot_payloads');
    await admin.query(`
      CREATE TRIGGER vidik_acceptance_reject_snapshot_payload
      BEFORE INSERT ON vidik_source_snapshot_payloads
      FOR EACH ROW EXECUTE FUNCTION public.vidik_acceptance_reject_snapshot_payload()
    `);
    const recoveryInput = {
      sourceId: 'au-austender-ocds', queryTemplateId: 'austender-contract-published-v1',
      queryFingerprint: 'e'.repeat(64), requestFingerprint: 'f'.repeat(64),
      retrievalStatus: 'success', httpStatus: 200, retrievedAt: '2026-12-16T00:00:00Z',
      adapterVersion: '1', contentType: 'application/json',
      payload: Buffer.from(JSON.stringify({ releases: [{ id: 'CN-RECOVERY' }] })),
      expiresAt: '2027-01-15T00:00:00Z'
    };
    try {
      await assert.rejects(
        () => snapshotStore.storeSourceSnapshot(recoveryInput),
        /acceptance-snapshot-payload-write-failed/,
        'payload storage failure must surface to the caller'
      );
    } finally {
      await admin.query('DROP TRIGGER IF EXISTS vidik_acceptance_reject_snapshot_payload ON vidik_source_snapshot_payloads');
      await admin.query('DROP FUNCTION IF EXISTS public.vidik_acceptance_reject_snapshot_payload()');
    }
    const rolledBackMetadata = await withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT count(*)::int AS count FROM vidik_source_snapshots WHERE request_fingerprint = $1', [recoveryInput.requestFingerprint])).rows[0].count
    );
    const usageAfterFailedStore = await withTenantTransaction(pool, IDENTITY_A, async client =>
      (await client.query('SELECT used_bytes FROM vidik_tenant_snapshot_usage WHERE tenant_id = $1', [TENANT_A])).rows[0].used_bytes
    );
    assert.equal(rolledBackMetadata, 0, 'failed payload persistence must not leave orphan snapshot metadata');
    assert.equal(Number(usageAfterFailedStore), 0, 'failed payload persistence must not consume tenant quota');

    const recoveredSnapshot = await snapshotStore.storeSourceSnapshot(recoveryInput);
    assert.equal(recoveredSnapshot.payloadStored, true, 'a transient payload-storage failure must be recoverable on retry');
    const recoveredExpiry = await snapshotStore.releaseExpiredSourceSnapshotPayloads({ now: '2027-02-01T00:00:00Z' });
    assert.equal(recoveredExpiry.deletedPayloads, 1, 'recovered payload must remain subject to tenant-scoped retention');
    assert.equal((await snapshotStore.getSourceSnapshot(recoveredSnapshot.snapshot.id)).payload_state, 'metadata-only');

    const outcomeA = await a.recordOutcome({ decisionId: decisionA.id, parameterName: 'expected-effect', checkpoint: '6-month', predicted: 10, observed: 8, decisionAt: '2026-01-01T00:00:00Z', outcomeAt: '2026-07-01T00:00:00Z' });
    assert.equal(outcomeA.tenant_id, TENANT_A);
    assert.equal(outcomeA.error, -2);

    await assert.rejects(
      () => b.recordOutcome({ decisionId: decisionA.id, parameterName: 'cross-tenant-attempt', checkpoint: '6-month', predicted: 1, observed: 1, decisionAt: '2026-01-01T00:00:00Z', outcomeAt: '2026-07-01T00:00:00Z' }),
      error => error && error.code === '23503',
      'cross-tenant outcome reference must be rejected by the composite tenant FK'
    );

    const audit1 = await a.appendAudit({ eventType: 'decision-created', aggregateType: 'decision', aggregateId: decisionA.id, payload: { checkpoint: 'acceptance-1' } });
    const audit2 = await a.appendAudit({ eventType: 'outcome-recorded', aggregateType: 'decision', aggregateId: decisionA.id, payload: { checkpoint: '6-month', observed: 8 } });
    assert.equal(BigInt(audit1.event_sequence), 1n);
    assert.equal(audit1.previous_hash, null);
    assert.equal(BigInt(audit2.event_sequence), 2n);
    assert.equal(audit2.previous_hash, audit1.event_hash);
    assert.equal((await b.getDecision('acceptance-lifecycle-b')).tenant_id, TENANT_B);

    await assert.rejects(() => admin.query('UPDATE vidik_audit_events SET payload = $1 WHERE id = $2', ['{}', audit1.id]), /append-only/);
    await assert.rejects(() => admin.query('DELETE FROM vidik_audit_events WHERE id = $1', [audit1.id]), /append-only/);

    const chain = await admin.query('SELECT tenant_id, event_sequence, event_type, aggregate_type, aggregate_id, payload, previous_hash, event_hash FROM vidik_audit_events WHERE tenant_id = $1 ORDER BY event_sequence', [TENANT_A]);
    assert.equal(chain.rows.length, 2);
    let previousHash = '';
    for (const row of chain.rows) {
      const expectedHash = sha256({ tenantId: row.tenant_id, eventSequence: Number(row.event_sequence), eventType: row.event_type, aggregateType: row.aggregate_type, aggregateId: row.aggregate_id, payload: row.payload, previousHash });
      assert.equal(row.event_hash, expectedHash);
      assert.equal(row.previous_hash, previousHash || null);
      previousHash = row.event_hash;
    }

    const isolation = await admin.query(`
      SELECT
        (SELECT count(*) FROM vidik_decisions WHERE tenant_id = $1) AS decisions_a,
        (SELECT count(*) FROM vidik_decisions WHERE tenant_id = $2) AS decisions_b,
        (SELECT count(*) FROM vidik_outcomes WHERE tenant_id = $1) AS outcomes_a,
        (SELECT count(*) FROM vidik_outcomes WHERE tenant_id = $2) AS outcomes_b,
        (SELECT count(*) FROM vidik_audit_events WHERE tenant_id = $1) AS audit_a,
        (SELECT count(*) FROM vidik_audit_events WHERE tenant_id = $2) AS audit_b
    `, [TENANT_A, TENANT_B]);
    assert.equal(Number(isolation.rows[0].decisions_a), 1);
    assert.equal(Number(isolation.rows[0].decisions_b), 1);
    assert.equal(Number(isolation.rows[0].outcomes_a), 1);
    assert.equal(Number(isolation.rows[0].outcomes_b), 0);
    assert.equal(Number(isolation.rows[0].audit_a), 2);
    assert.equal(Number(isolation.rows[0].audit_b), 0);

    const role = await admin.query('SELECT rolsuper FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
    assert.equal(role.rows[0].rolsuper, false);
    const rls = await admin.query(`
      SELECT c.relname, c.relforcerowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname IN ('vidik_decisions','vidik_outcomes','vidik_audit_events','vidik_tenant_snapshot_usage','vidik_source_snapshots','vidik_source_snapshot_payloads')
      ORDER BY c.relname
    `);
    assert.equal(rls.rows.length, 6);
    assert.ok(rls.rows.every(row => row.relforcerowsecurity === true));
  } finally {
    if (pool) await pool.end();
    await cleanupDatabase(admin);
    await admin.end();
  }
});
