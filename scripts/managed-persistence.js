'use strict';

const crypto = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
const { normalizeVerifiedIdentity, assertRole } = require('./authenticated-identity');
const { SOURCE_REGISTRY } = require('../js/source-registry');

function fail(code, detail) {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  throw error;
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function sha256(value) {
  return crypto.createHash('sha256').update(stable(value)).digest('hex');
}

function requirePool(pool) {
  if (!pool || typeof pool.connect !== 'function') fail('managed-pool-required');
  return pool;
}

async function withTenantTransaction(pool, identityInput, operation) {
  const identity = normalizeVerifiedIdentity(identityInput);
  if (typeof operation !== 'function') fail('transaction-operation-required');
  const client = await requirePool(pool).connect();
  try {
    await client.query('BEGIN');
    // SET LOCAL is transaction-scoped; the value comes only from verified server identity.
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [identity.tenantId]);
    const result = await operation(client, identity);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

function createManagedPersistence(options = {}) {
  const pool = requirePool(options.pool);
  // Keep the verified input as the authorization source. The normalized identity is
  // returned for consumers, but is not treated as a new authentication assertion.
  const identityInput = options.identity;
  const identity = normalizeVerifiedIdentity(identityInput);

  return {
    identity,

    async verifySourceCatalogue({ sources = SOURCE_REGISTRY.filter(source => source.enabled !== false) } = {}) {
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `SELECT source_id, provider, jurisdiction, domain, access_method, endpoint_origin, license
             FROM vidik_source_catalogue WHERE enabled = true ORDER BY source_id`
        );
        const rows = new Map(result.rows.map(row => [row.source_id, row]));
        const missing = [];
        const mismatched = [];
        const expectedIds = new Set(sources.map(source => source.sourceId));
        const unexpected = [...rows.keys()].filter(sourceId => !expectedIds.has(sourceId)).sort();
        for (const source of sources) {
          const actual = rows.get(source.sourceId);
          if (!actual) { missing.push(source.sourceId); continue; }
          const expected = {
            provider: source.provider,
            jurisdiction: source.jurisdiction,
            domain: source.domain,
            access_method: source.accessMethod,
            endpoint_origin: new URL(source.url).origin,
            license: source.licensePolicy || source.license || null
          };
          const differences = Object.keys(expected).filter(key => (actual[key] ?? null) !== (expected[key] ?? null));
          if (differences.length) mismatched.push({ sourceId: source.sourceId, fields: differences });
        }
        return { consistent: missing.length === 0 && mismatched.length === 0 && unexpected.length === 0, expectedCount: sources.length, databaseCount: rows.size, missing, mismatched, unexpected };
      });
    },

    async storeSourceSnapshot(input = {}) {
      assertRole(identityInput, ['admin', 'operator', 'reviewer']);
      const required = ['sourceId', 'queryFingerprint', 'requestFingerprint', 'retrievalStatus', 'adapterVersion'];
      for (const key of required) if (!input[key]) fail(`missing-snapshot-field:${key}`);
      for (const key of ['queryFingerprint', 'requestFingerprint']) {
        if (!/^[a-f0-9]{64}$/.test(input[key])) fail(`invalid-snapshot-fingerprint:${key}`);
      }
      const allowedStatuses = new Set(['success','empty','rate-limited','quota-exhausted','upstream-5xx','upstream-4xx','transport','timeout','parse-failure','response-size-limit','configuration','policy-rejected','unknown']);
      if (!allowedStatuses.has(input.retrievalStatus)) fail('invalid-snapshot-retrieval-status');
      const raw = input.payload === undefined || input.payload === null ? null : Buffer.from(input.payload);
      const compressed = raw && raw.length ? gzipSync(raw, { mtime: 0 }) : null;
      const computedContentHash = raw ? crypto.createHash('sha256').update(raw).digest('hex') : null;
      if (input.contentSha256 !== undefined && input.contentSha256 !== null) {
        if (!/^[a-f0-9]{64}$/.test(input.contentSha256)) fail('invalid-snapshot-content-hash');
        if (computedContentHash && input.contentSha256 !== computedContentHash) fail('snapshot-content-hash-mismatch');
      }
      const contentHash = input.contentSha256 || computedContentHash;
      const compressedHash = compressed ? crypto.createHash('sha256').update(compressed).digest('hex') : null;
      const retrievedAt = input.retrievedAt || new Date().toISOString();
      return withTenantTransaction(pool, identityInput, async client => {
        const inserted = await client.query(
          `INSERT INTO vidik_source_snapshots
             (source_id, query_template_id, query_fingerprint, request_fingerprint, retrieval_status,
              http_status, retrieved_at, content_sha256, content_type, uncompressed_bytes,
              record_count, parser_version, adapter_version, evidence_state, rejection_reason, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,$8,$9,$10,$11,$12,$13,$14,$15,$16::timestamptz)
           RETURNING id, tenant_id, source_id, retrieval_status, content_sha256, payload_state, retrieved_at, expires_at`,
          [input.sourceId, input.queryTemplateId || null, input.queryFingerprint, input.requestFingerprint,
            input.retrievalStatus, input.httpStatus ?? null, retrievedAt, contentHash,
            input.contentType || null, input.uncompressedBytes ?? raw?.length ?? null,
            input.recordCount ?? null, input.parserVersion || null, input.adapterVersion,
            input.evidenceState || 'unreviewed', input.rejectionReason || null, input.expiresAt || null]
        );
        const snapshot = inserted.rows[0];
        let payloadStored = false;
        if (compressed) {
          const stored = await client.query(
            'SELECT public.vidik_store_source_snapshot_payload($1::uuid, $2::bytea, $3::text) AS stored',
            [snapshot.id, compressed, compressedHash]
          );
          payloadStored = stored.rows[0]?.stored === true;
        }
        return { snapshot: { ...snapshot, payload_state: payloadStored ? 'compressed' : 'metadata-only' }, payloadStored, compressedBytes: compressed?.length || 0, uncompressedBytes: raw?.length || 0 };
      });
    },

    async getSourceSnapshot(snapshotId) {
      if (!snapshotId || typeof snapshotId !== 'string') fail('invalid-snapshot-id');
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `SELECT id, tenant_id, source_id, query_template_id, query_fingerprint, request_fingerprint,
                  retrieval_status, http_status, retrieved_at, content_sha256, content_type,
                  uncompressed_bytes, record_count, parser_version, adapter_version, evidence_state,
                  rejection_reason, payload_state, expires_at
             FROM vidik_source_snapshots WHERE id = $1::uuid`,
          [snapshotId]
        );
        return result.rows[0] || null;
      });
    },

    async getSourceSnapshotPayload(snapshotId, { maxOutputBytes = 2097152 } = {}) {
      if (!snapshotId || typeof snapshotId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(snapshotId)) fail('invalid-snapshot-id');
      if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > 2097152) fail('invalid-snapshot-output-limit');
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `SELECT s.id, s.content_sha256, s.uncompressed_bytes, s.payload_state,
                  p.compressed_payload, p.compressed_sha256
             FROM vidik_source_snapshots s
             LEFT JOIN vidik_source_snapshot_payloads p
               ON p.tenant_id = s.tenant_id AND p.snapshot_id = s.id
            WHERE s.id = $1::uuid
              AND (s.expires_at IS NULL OR s.expires_at > now())`,
          [snapshotId]
        );
        const row = result.rows[0];
        if (!row) return null;
        if (!row.compressed_payload) {
          if (row.payload_state === 'compressed') fail('snapshot-payload-missing');
          return { snapshotId: row.id, stored: false, payload: null, reason: 'metadata-only' };
        }
        const compressed = Buffer.from(row.compressed_payload);
        const compressedHash = crypto.createHash('sha256').update(compressed).digest('hex');
        if (!row.compressed_sha256 || compressedHash !== row.compressed_sha256) fail('snapshot-compressed-hash-mismatch');
        let payload;
        try {
          payload = gunzipSync(compressed, { maxOutputLength: maxOutputBytes });
        } catch (error) {
          if (error?.code === 'ERR_BUFFER_TOO_LARGE') fail('snapshot-output-size-limit');
          fail('snapshot-payload-decompression-failed');
        }
        if (payload.length > maxOutputBytes) fail('snapshot-output-size-limit');
        if (row.uncompressed_bytes !== null && row.uncompressed_bytes !== undefined && Number(row.uncompressed_bytes) !== payload.length) fail('snapshot-uncompressed-size-mismatch');
        const contentHash = crypto.createHash('sha256').update(payload).digest('hex');
        if (!row.content_sha256 || contentHash !== row.content_sha256) fail('snapshot-content-hash-mismatch');
        return { snapshotId: row.id, stored: true, payload, contentSha256: contentHash, compressedSha256: compressedHash };
      });
    },

    async releaseExpiredSourceSnapshotPayloads({ now = new Date().toISOString() } = {}) {
      assertRole(identityInput, ['admin', 'operator']);
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `DELETE FROM vidik_source_snapshot_payloads p
            USING vidik_source_snapshots s
            WHERE p.tenant_id = s.tenant_id AND p.snapshot_id = s.id
              AND s.expires_at IS NOT NULL AND s.expires_at <= $1::timestamptz
            RETURNING p.snapshot_id`,
          [now]
        );
        return { deletedPayloads: result.rowCount || 0, snapshotIds: result.rows.map(row => row.snapshot_id) };
      });
    },

    async createDecision(input = {}) {
      if (!input.decisionKey || typeof input.decisionKey !== 'string') fail('invalid-decision-key');
      if (input.payload === undefined) fail('decision-payload-required');
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `INSERT INTO vidik_decisions (tenant_id, decision_key, payload)
           VALUES (current_setting('app.tenant_id', true)::uuid, $1, $2::jsonb)
           RETURNING id, tenant_id, decision_key, payload, created_at, updated_at`,
          [input.decisionKey, JSON.stringify(input.payload)]
        );
        return result.rows[0];
      });
    },

    async getDecision(decisionKey) {
      if (!decisionKey || typeof decisionKey !== 'string') fail('invalid-decision-key');
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `SELECT id, tenant_id, decision_key, payload, created_at, updated_at
             FROM vidik_decisions
            WHERE decision_key = $1`,
          [decisionKey]
        );
        return result.rows[0] || null;
      });
    },

    async recordOutcome(input = {}) {
      assertRole(identityInput, ['admin', 'operator', 'reviewer']);
      const required = ['decisionId', 'parameterName', 'checkpoint', 'predicted', 'observed', 'decisionAt', 'outcomeAt'];
      for (const key of required) if (input[key] === undefined || input[key] === null) fail(`missing-outcome-field:${key}`);
      if (!Number.isFinite(input.predicted) || !Number.isFinite(input.observed)) fail('invalid-outcome-value');
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `INSERT INTO vidik_outcomes
             (tenant_id, decision_id, parameter_name, checkpoint, predicted, observed, decision_at, outcome_at)
           VALUES
             (current_setting('app.tenant_id', true)::uuid, $1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz)
           RETURNING id, tenant_id, decision_id, parameter_name, checkpoint, predicted, observed, error, decision_at, outcome_at, created_at`,
          [input.decisionId, input.parameterName, input.checkpoint, input.predicted, input.observed, input.decisionAt, input.outcomeAt]
        );
        return result.rows[0];
      });
    },

    async appendAudit(input = {}) {
      assertRole(identityInput, ['admin', 'operator', 'reviewer']);
      for (const key of ['eventType', 'aggregateType', 'aggregateId']) if (!input[key]) fail(`missing-audit-field:${key}`);
      return withTenantTransaction(pool, identityInput, async client => {
        const previous = await client.query(
          `SELECT event_sequence, event_hash
             FROM vidik_audit_events
            WHERE tenant_id = current_setting('app.tenant_id', true)::uuid
            ORDER BY event_sequence DESC
            LIMIT 1
            FOR UPDATE`
        );
        const previousSequence = previous.rows[0]?.event_sequence ?? 0;
        const previousHash = previous.rows[0]?.event_hash ?? '';
        const eventSequence = Number(previousSequence) + 1;
        const payload = input.payload ?? null;
        const eventHash = sha256({ tenantId: identity.tenantId, eventSequence, eventType: input.eventType, aggregateType: input.aggregateType, aggregateId: input.aggregateId, payload, previousHash });
        const result = await client.query(
          `INSERT INTO vidik_audit_events
             (tenant_id, event_sequence, event_type, aggregate_type, aggregate_id, payload, previous_hash, event_hash)
           VALUES
             (current_setting('app.tenant_id', true)::uuid, $1, $2, $3, $4::uuid, $5::jsonb, $6, $7)
           RETURNING id, tenant_id, event_sequence, event_type, aggregate_type, aggregate_id, payload, previous_hash, event_hash, created_at`,
          [eventSequence, input.eventType, input.aggregateType, input.aggregateId, JSON.stringify(payload), previousHash || null, eventHash]
        );
        return result.rows[0];
      });
    },
  };
}

module.exports = { stable, sha256, withTenantTransaction, createManagedPersistence };
