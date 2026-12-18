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

const DEFAULT_MAX_SNAPSHOT_UNCOMPRESSED_BYTES = 2 * 1024 * 1024;
const MAX_SNAPSHOT_UNCOMPRESSED_BYTES = 16 * 1024 * 1024;
const MAX_SNAPSHOT_READ_BYTES = DEFAULT_MAX_SNAPSHOT_UNCOMPRESSED_BYTES;
const APPROVED_SNAPSHOT_FIELDS = new Set([
  'abstract', 'amount', 'authors', 'buyer', 'citationCount', 'confidenceInterval',
  'contractValue', 'contracts', 'country', 'currency', 'date', 'description',
  'doi', 'effectSize', 'evidenceType', 'id', 'identifier', 'intervention',
  'issue', 'journal', 'jurisdiction', 'keywords', 'license', 'methodology',
  'name', 'outcome', 'pages', 'population', 'publicationDate', 'publicationYear',
  'publishedAt', 'publisher', 'recordCount', 'releases', 'sampleSize', 'scheme',
  'source', 'sourceId', 'status', 'studyDesign', 'studyType', 'supplier',
  'tender', 'title', 'uri', 'url', 'value', 'volume', 'awards', 'comparator'
]);
const SENSITIVE_SNAPSHOT_FIELD = /(?:authorization|cookie|credential|password|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|email|phone|contact|address)/i;

function sanitizeSnapshotEvidence(value, depth = 0, budget = { nodes: 0 }, fieldName = null) {
  if (depth > 12) fail('snapshot-payload-depth-limit');
  budget.nodes += 1;
  if (budget.nodes > 20000) fail('snapshot-payload-complexity-limit');
  if (Array.isArray(value)) {
    return value.slice(0, 5000).map(item => sanitizeSnapshotEvidence(item, depth + 1, budget, fieldName))
      .filter(item => item !== undefined);
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const [key, item] of Object.entries(value)) {
      if (!APPROVED_SNAPSHOT_FIELDS.has(key) || SENSITIVE_SNAPSHOT_FIELD.test(key)) continue;
      const safe = sanitizeSnapshotEvidence(item, depth + 1, budget, key);
      if (safe !== undefined) clean[key] = safe;
    }
    return clean;
  }
  if (typeof value === 'string') {
    if (value.length > 20000) return undefined;
    if (fieldName === 'url' || fieldName === 'uri') {
      try {
        const parsed = new URL(value);
        for (const key of [...parsed.searchParams.keys()]) {
          if (/(?:authorization|credential|password|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|signature|^sig$)/i.test(key)) {
            parsed.searchParams.delete(key);
          }
        }
        parsed.hash = '';
        return parsed.toString();
      } catch {
        return undefined;
      }
    }
    return value;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean' || value === null) return value;
  return undefined;
}

function prepareSnapshotPayload(payload, maxUncompressedBytes) {
  if (payload === undefined || payload === null) {
    return { raw: null, retained: null, rejectionReason: null };
  }
  const raw = Buffer.from(payload);
  if (raw.length > maxUncompressedBytes) {
    return { raw, retained: null, rejectionReason: 'snapshot-payload-too-large' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    return { raw, retained: null, rejectionReason: 'snapshot-payload-invalid-json' };
  }
  let filtered;
  try {
    filtered = sanitizeSnapshotEvidence(parsed);
  } catch (error) {
    if (error.code === 'snapshot-payload-depth-limit' || error.code === 'snapshot-payload-complexity-limit') {
      return { raw, retained: null, rejectionReason: error.code };
    }
    throw error;
  }
  if (!filtered || typeof filtered !== 'object' || Array.isArray(filtered) || Object.keys(filtered).length === 0) {
    return { raw, retained: null, rejectionReason: 'snapshot-payload-no-approved-fields' };
  }
  return { raw, retained: Buffer.from(JSON.stringify(filtered)), rejectionReason: null };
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
  const maxSnapshotUncompressedBytes = options.maxSnapshotUncompressedBytes ?? DEFAULT_MAX_SNAPSHOT_UNCOMPRESSED_BYTES;
  if (!Number.isSafeInteger(maxSnapshotUncompressedBytes) || maxSnapshotUncompressedBytes < 1 || maxSnapshotUncompressedBytes > MAX_SNAPSHOT_UNCOMPRESSED_BYTES) {
    fail('invalid-snapshot-uncompressed-size-limit');
  }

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
        return { consistent: missing.length === 0 && mismatched.length === 0, expectedCount: sources.length, databaseCount: rows.size, missing, mismatched };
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
      const prepared = prepareSnapshotPayload(input.payload, maxSnapshotUncompressedBytes);
      const raw = prepared.raw;
      const retained = prepared.retained;
      const compressed = retained && retained.length ? gzipSync(retained, { mtime: 0 }) : null;
      const contentHash = input.contentSha256 || (raw ? crypto.createHash('sha256').update(raw).digest('hex') : null);
      const compressedHash = compressed ? crypto.createHash('sha256').update(compressed).digest('hex') : null;
      const rejectionReason = input.rejectionReason || prepared.rejectionReason || null;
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
            input.evidenceState || 'unreviewed', rejectionReason, input.expiresAt || null]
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
        return { snapshot: { ...snapshot, payload_state: payloadStored ? 'compressed' : 'metadata-only' }, payloadStored, rejectionReason, compressedBytes: compressed?.length || 0, uncompressedBytes: raw?.length || 0 };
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

    async getSourceSnapshotPayload(snapshotId) {
      if (!snapshotId || typeof snapshotId !== 'string') fail('invalid-snapshot-id');
      return withTenantTransaction(pool, identityInput, async client => {
        const result = await client.query(
          `SELECT s.id, s.source_id, s.content_sha256, s.payload_state,
                  p.compressed_payload, p.compressed_sha256
             FROM vidik_source_snapshots s
             JOIN vidik_source_snapshot_payloads p
               ON p.tenant_id = s.tenant_id AND p.snapshot_id = s.id
            WHERE s.id = $1::uuid AND s.payload_state = 'compressed'`,
          [snapshotId]
        );
        const row = result.rows[0];
        if (!row) return null;
        const compressed = row.compressed_payload;
        const actualHash = crypto.createHash('sha256').update(compressed).digest('hex');
        if (actualHash !== row.compressed_sha256) fail('snapshot-compressed-hash-mismatch');
        let decoded;
        try {
          decoded = gunzipSync(compressed, { maxOutputLength: MAX_SNAPSHOT_READ_BYTES });
        } catch (error) {
          if (error && (error.code === 'ERR_BUFFER_TOO_LARGE' || error.code === 'Z_BUF_ERROR')) {
            fail('snapshot-decompressed-size-limit');
          }
          fail('snapshot-payload-decompression-failed');
        }
        let payload;
        try {
          payload = JSON.parse(decoded.toString('utf8'));
        } catch {
          fail('snapshot-payload-invalid-json');
        }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          fail('snapshot-payload-invalid-shape');
        }
        return {
          snapshotId: row.id,
          sourceId: row.source_id,
          payload,
          compressedBytes: compressed.length,
          uncompressedBytes: decoded.length
        };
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
