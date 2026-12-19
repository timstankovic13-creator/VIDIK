'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createManagedPersistence, withTenantTransaction, sha256 } = require('../scripts/managed-persistence');

const TENANT = '11111111-1111-4111-8111-111111111111';
const DECISION = '22222222-2222-4222-8222-222222222222';
const AGGREGATE = DECISION;

function makeClient(responses = []) {
  const queries = [];
  let index = 0;
  return {
    queries,
    async query(text, params) {
      queries.push({ text, params });
      if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
      if (text.includes("set_config('app.tenant_id'")) return { rows: [] };
      return responses[index++] || { rows: [] };
    },
    release() { this.released = true; },
  };
}

function makePool(client) {
  return { async connect() { return client; } };
}

function identity(role = 'operator', tenantId = TENANT) {
  return { verified: true, sub: 'user-1', tenant_id: tenantId, role, iss: 'https://issuer.example', aud: 'vidik' };
}

test('source snapshot storage binds verified tenant and delegates compressed payload to quota function', async () => {
  const client = makeClient([
    { rows: [{ id: DECISION, tenant_id: TENANT, source_id: 'au-austender-ocds', retrieval_status: 'success', payload_state: 'metadata-only' }] },
    { rows: [{ stored: true }] }
  ]);
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  const result = await store.storeSourceSnapshot({
    sourceId: 'au-austender-ocds', queryTemplateId: 'austender-v1',
    queryFingerprint: 'a'.repeat(64), requestFingerprint: 'b'.repeat(64),
    retrievalStatus: 'success', httpStatus: 200, adapterVersion: '1',
    contentType: 'application/json', payload: Buffer.from('{"releases":[]}'),
    expiresAt: '2027-01-01T00:00:00Z'
  });
  assert.equal(result.payloadStored, true);
  assert.equal(result.snapshot.tenant_id, TENANT);
  assert.ok(result.compressedBytes > 0);
  const insert = client.queries.find(q => q.text.includes('INSERT INTO vidik_source_snapshots'));
  assert.ok(insert);
  const columnsStart = insert.text.indexOf('(');
  const columnsEnd = insert.text.indexOf(')', columnsStart);
  const insertColumns = insert.text.slice(columnsStart + 1, columnsEnd).split(',').map(column => column.trim());
  assert.ok(columnsEnd > columnsStart, 'snapshot metadata insert must expose its column list');
  assert.ok(!insertColumns.includes('tenant_id'), 'tenant_id must be omitted so database identity context supplies it');
  const quota = client.queries.find(q => q.text.includes('vidik_store_source_snapshot_payload'));
  assert.ok(quota);
  assert.equal(quota.params[0], DECISION);
  assert.match(quota.params[2], /^[a-f0-9]{64}$/);
});

test('supplied snapshot content hash must match raw payload before opening a transaction', async () => {
  const client = makeClient();
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  await assert.rejects(() => store.storeSourceSnapshot({
    sourceId: 'au-austender-ocds', queryFingerprint: 'a'.repeat(64),
    requestFingerprint: 'b'.repeat(64), retrievalStatus: 'success',
    adapterVersion: '1', payload: Buffer.from('verified source body'),
    contentSha256: 'c'.repeat(64)
  }), { code: 'snapshot-content-hash-mismatch' });
  await assert.rejects(() => store.storeSourceSnapshot({
    sourceId: 'au-austender-ocds', queryFingerprint: 'a'.repeat(64),
    requestFingerprint: 'b'.repeat(64), retrievalStatus: 'success',
    adapterVersion: '1', payload: Buffer.from('verified source body'),
    contentSha256: 'not-a-sha256'
  }), { code: 'invalid-snapshot-content-hash' });
  assert.equal(client.queries.length, 0, 'invalid content provenance must fail before a database transaction');
});

test('snapshot payload read-back verifies compressed and raw hashes within a bounded output size', async () => {
  const { gzipSync } = require('node:zlib');
  const crypto = require('node:crypto');
  const raw = Buffer.from('verified source snapshot payload');
  const compressed = gzipSync(raw, { mtime: 0 });
  const compressedSha256 = crypto.createHash('sha256').update(compressed).digest('hex');
  const contentSha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const response = { rows: [{
    id: DECISION, content_sha256: contentSha256, uncompressed_bytes: raw.length,
    payload_state: 'compressed', compressed_payload: compressed,
    compressed_sha256: compressedSha256
  }] };
  // The same snapshot is queried twice: once for successful read-back and once
  // with a deliberately smaller output bound. Keep both mock responses identical.
  const client = makeClient([response, response]);
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  const result = await store.getSourceSnapshotPayload(DECISION);
  assert.equal(result.stored, true);
  assert.deepEqual(result.payload, raw);
  assert.match(client.queries.find(q => q.text.includes('LEFT JOIN vidik_source_snapshot_payloads')).text, /p\.tenant_id = s\.tenant_id AND p\.snapshot_id = s\.id/);
  await assert.rejects(() => store.getSourceSnapshotPayload(DECISION, { maxOutputBytes: raw.length - 1 }), { code: 'snapshot-output-size-limit' });
});

test('metadata-only snapshot payload read-back remains explicit', async () => {
  const client = makeClient([{ rows: [{ id: DECISION, payload_state: 'metadata-only', compressed_payload: null }] }]);
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  const result = await store.getSourceSnapshotPayload(DECISION);
  assert.deepEqual(result, { snapshotId: DECISION, stored: false, payload: null, reason: 'metadata-only' });
});

test('snapshot payload read-back rejects malformed snapshot IDs before database access', async () => {
  const client = makeClient();
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  await assert.rejects(() => store.getSourceSnapshotPayload('not-a-uuid'), { code: 'invalid-snapshot-id' });
  assert.equal(client.queries.length, 0);
});

test('snapshot payload read-back rejects a compressed payload hash mismatch', async () => {
  const { gzipSync } = require('node:zlib');
  const raw = Buffer.from('verified source snapshot payload');
  const client = makeClient([{
    rows: [{
      id: DECISION, content_sha256: 'a'.repeat(64), uncompressed_bytes: raw.length,
      payload_state: 'compressed', compressed_payload: gzipSync(raw),
      compressed_sha256: 'b'.repeat(64)
    }]
  }]);
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  await assert.rejects(() => store.getSourceSnapshotPayload(DECISION), { code: 'snapshot-compressed-hash-mismatch' });
});

test('invalid snapshot metadata fails before opening a transaction', async () => {
  const client = makeClient();
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  await assert.rejects(() => store.storeSourceSnapshot({ sourceId: 'x', queryFingerprint: 'bad', requestFingerprint: 'b'.repeat(64), retrievalStatus: 'success', adapterVersion: '1' }), { code: 'invalid-snapshot-fingerprint:queryFingerprint' });
  assert.equal(client.queries.length, 0);
});

test('tenant transaction binds app.tenant_id from verified identity and commits atomically', async () => {
  const client = makeClient();
  const result = await withTenantTransaction(makePool(client), identity(), async (_db, verified) => verified.tenantId);
  assert.equal(result, TENANT);
  assert.deepEqual(client.queries.slice(0, 2).map(q => q.text), ['BEGIN', "SELECT set_config('app.tenant_id', $1, true)"]);
  assert.deepEqual(client.queries[1].params, [TENANT]);
  assert.equal(client.queries.at(-1).text, 'COMMIT');
  assert.equal(client.released, true);
});

test('decision persistence never accepts tenant_id from the write payload', async () => {
  const client = makeClient([{ rows: [{ id: DECISION, tenant_id: TENANT, decision_key: 'd-1', payload: { problem: 'test' } }] }]);
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  const row = await store.createDecision({ decisionKey: 'd-1', payload: { problem: 'test', tenant_id: 'attacker-controlled' } });
  assert.equal(row.tenant_id, TENANT);
  const insert = client.queries.find(q => q.text.includes('INSERT INTO vidik_decisions'));
  assert.ok(insert);
  assert.match(insert.text, /current_setting\('app\.tenant_id', true\)::uuid/);
  assert.ok(!insert.text.includes('$3'));
});

test('cross-tenant identity cannot be replaced by caller-supplied tenant input', async () => {
  const client = makeClient([{ rows: [{ id: DECISION, tenant_id: TENANT }] }]);
  const store = createManagedPersistence({ pool: makePool(client), identity: identity('operator') });
  await store.createDecision({ decisionKey: 'd-2', tenantId: '33333333-3333-4333-8333-333333333333', payload: {} });
  const config = client.queries.find(q => q.text.includes("set_config('app.tenant_id'"));
  assert.deepEqual(config.params, [TENANT]);
});

test('outcome and audit writes require a permitted role and remain tenant-bound', async () => {
  const outcomeClient = makeClient([{ rows: [{ id: 'o-1', tenant_id: TENANT, decision_id: DECISION }] }]);
  const store = createManagedPersistence({ pool: makePool(outcomeClient), identity: identity('reviewer') });
  await store.recordOutcome({ decisionId: DECISION, parameterName: 'effect', checkpoint: '6-month', predicted: 10, observed: 9, decisionAt: '2026-01-01T00:00:00Z', outcomeAt: '2026-07-01T00:00:00Z' });
  const outcomeInsert = outcomeClient.queries.find(q => q.text.includes('INSERT INTO vidik_outcomes'));
  assert.ok(outcomeInsert);
  assert.match(outcomeInsert.text, /current_setting\('app\.tenant_id', true\)::uuid/);

  const auditClient = makeClient([{ rows: [] }, { rows: [{ id: 'a-1', tenant_id: TENANT, event_sequence: 1, event_hash: sha256({ tenantId: TENANT, eventSequence: 1, eventType: 'decision', aggregateType: 'decision', aggregateId: AGGREGATE, payload: null, previousHash: '' }) }] }]);
  const auditStore = createManagedPersistence({ pool: makePool(auditClient), identity: identity('operator') });
  const event = await auditStore.appendAudit({ eventType: 'decision', aggregateType: 'decision', aggregateId: AGGREGATE });
  assert.equal(event.tenant_id, TENANT);
  const auditInsert = auditClient.queries.find(q => q.text.includes('INSERT INTO vidik_audit_events'));
  assert.ok(auditInsert);
  assert.match(auditInsert.text, /current_setting\('app\.tenant_id', true\)::uuid/);
});

test('viewer cannot write outcomes or audit events', async () => {
  const store = createManagedPersistence({ pool: makePool(makeClient()), identity: identity('viewer') });
  await assert.rejects(() => store.recordOutcome({ decisionId: DECISION, parameterName: 'effect', checkpoint: '6-month', predicted: 1, observed: 1, decisionAt: '2026-01-01T00:00:00Z', outcomeAt: '2026-07-01T00:00:00Z' }), { code: 'insufficient-role' });
  await assert.rejects(() => store.appendAudit({ eventType: 'decision', aggregateType: 'decision', aggregateId: AGGREGATE }), { code: 'insufficient-role' });
});

test('transaction rolls back on persistence failure and always releases the client', async () => {
  const client = makeClient();
  const originalQuery = client.query;
  client.query = async function(text, params) {
    if (typeof text === 'string' && text.includes('set_config')) throw Object.assign(new Error('db-failure'), { code: 'db-failure' });
    return originalQuery.call(this, text, params);
  };
  await assert.rejects(() => withTenantTransaction(makePool(client), identity(), async () => 'unreachable'), { code: 'db-failure' });
  assert.equal(client.queries.at(-1).text, 'ROLLBACK');
  assert.equal(client.released, true);
});

test('source catalogue parity rejects extra enabled database entries', async () => {
  const client = makeClient([{
    rows: [
      { source_id: 'expected-source', provider: 'Example', jurisdiction: 'CA', domain: 'local-baseline', access_method: 'json-api', endpoint_origin: 'https://example.gov', license: 'CC0' },
      { source_id: 'unexpected-source', provider: 'Unregistered', jurisdiction: 'CA', domain: 'local-baseline', access_method: 'json-api', endpoint_origin: 'https://extra.gov', license: null }
    ]
  }]);
  const store = createManagedPersistence({ pool: makePool(client), identity: identity() });
  const result = await store.verifySourceCatalogue({
    sources: [{
      sourceId: 'expected-source', provider: 'Example', jurisdiction: 'CA',
      domain: 'local-baseline', accessMethod: 'json-api',
      url: 'https://example.gov/api', license: 'CC0'
    }]
  });
  assert.equal(result.consistent, false);
  assert.deepEqual(result.unexpected, ['unexpected-source']);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.mismatched, []);
});
