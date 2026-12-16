'use strict';

const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { AsyncLocalStorage } = require('node:async_hooks');

const captureScope = new AsyncLocalStorage();

const SCHEMA_VERSION = 'vidik.discovery-capture.v1';
const DEFAULT_MAX_BODY_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const DEFAULT_MAX_RECORDS = 10000;
const SAFE_RESPONSE_HEADERS = ['content-type', 'retry-after', 'etag', 'last-modified', 'content-length', 'location'];
const SECRET_QUERY_KEYS = /^(?:api[_-]?key|key|token|access[_-]?token|client[_-]?secret|signature|sig)$/i;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function sanitizeUrl(rawUrl, baseUrl = undefined) {
  const url = new URL(String(rawUrl), baseUrl);
  for (const [key] of url.searchParams) {
    if (SECRET_QUERY_KEYS.test(key)) url.searchParams.set(key, '[REDACTED]');
  }
  url.hash = '';
  return url.toString();
}

function requestDetails(input, init = {}) {
  const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : String(input?.url || input);
  const method = String(init.method || input?.method || 'GET').toUpperCase();
  return { method, url: sanitizeUrl(rawUrl) };
}

function requestKey(request, scope = captureScope.getStore()) {
  return sha256(Buffer.from((scope == null ? '' : String(scope) + '\n') + request.method + '\n' + request.url));
}

function withDiscoveryCaptureScope(scope, callback) {
  if (typeof callback !== 'function' || scope == null || String(scope).length === 0) {
    throw new Error('discovery-capture-scope-invalid');
  }
  return captureScope.run(String(scope), callback);
}

function safeHeaders(headers, baseUrl) {
  const result = {};
  for (const name of SAFE_RESPONSE_HEADERS) {
    const value = headers?.get?.(name);
    if (value !== null && value !== undefined) {
      result[name] = name === 'location' ? sanitizeUrl(value, baseUrl) : String(value);
    }
  }
  return result;
}

function responseAdapter(record, suppliedBytes = null) {
  const bytes = suppliedBytes ? Buffer.from(suppliedBytes) : Buffer.from(record.bodyBase64 || '', 'base64');
  const headers = {
    get(name) {
      return record.headers?.[String(name).toLowerCase()] ?? null;
    }
  };
  return {
    ok: record.status >= 200 && record.status < 300,
    status: record.status,
    statusText: record.statusText || '',
    headers,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    text: async () => bytes.toString('utf8'),
    json: async () => JSON.parse(bytes.toString('utf8'))
  };
}

function createRecordingFetch({ fetchImpl = globalThis.fetch, maxBodyBytes = DEFAULT_MAX_BODY_BYTES, maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES, maxRecords = DEFAULT_MAX_RECORDS, now = () => new Date().toISOString(), onRecord = null } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('discovery-capture-fetch-required');
  for (const [name, value] of Object.entries({ maxBodyBytes, maxTotalBytes, maxRecords })) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('discovery-capture-limit-invalid:' + name);
  }
  const records = [];
  let storedBytes = 0;
  let droppedRecords = 0;
  let persistenceFailures = 0;
  let nextSequence = 0;
  async function persistRecord(record) {
    if (typeof onRecord !== 'function') return;
    try { await onRecord({ ...record }); }
    catch (error) {
      persistenceFailures += 1;
      record.persistenceError = String(error?.message || error).slice(0, 500);
    }
  }

  async function recordingFetch(input, init = {}) {
    const request = requestDetails(input, init);
    const record = {
      sequence: ++nextSequence,
      capturedAt: now(),
      method: request.method,
      url: request.url,
      requestKey: requestKey(request),
      ...(captureScope.getStore() == null ? {} : { scope: String(captureScope.getStore()) })
    };
    if (records.length >= maxRecords) {
      droppedRecords += 1;
      return fetchImpl(input, init);
    }
    try {
      const response = await fetchImpl(input, init);
      const bytes = Buffer.from(await response.arrayBuffer());
      record.status = Number(response.status);
      record.statusText = String(response.statusText || '');
      record.headers = safeHeaders(response.headers, request.url);
      record.bodyByteLength = bytes.length;
      record.bodySha256 = sha256(bytes);
      // Store the smaller of the original bytes and a gzip representation. The
      // per-response limit remains a raw-byte safety bound; the aggregate budget
      // applies to the actual persisted payload, not the uncompressed response.
      const withinRawLimit = bytes.length <= maxBodyBytes;
      const compressed = withinRawLimit ? zlib.gzipSync(bytes) : null;
      const useGzip = Boolean(compressed && compressed.length < bytes.length);
      const storedBody = useGzip ? compressed : bytes;
      const withinLimits = withinRawLimit && storedBytes + storedBody.length <= maxTotalBytes;
      record.replayable = withinLimits;
      if (withinLimits) {
        record.bodyEncoding = useGzip ? 'gzip' : 'identity';
        record.bodyBase64 = storedBody.toString('base64');
        record.storedBodyByteLength = storedBody.length;
        storedBytes += storedBody.length;
      } else {
        record.omissionReason = bytes.length > maxBodyBytes ? 'response-body-limit-exceeded' : 'capture-total-byte-budget-exceeded';
      }
      records.push(record);
      await persistRecord(record);
      return responseAdapter(record, bytes);
    } catch (error) {
      record.error = { name: String(error?.name || 'Error'), message: String(error?.message || error) };
      record.replayable = true;
      records.push(record);
      await persistRecord(record);
      throw error;
    }
  }

  return {
    fetchImpl: recordingFetch,
    exportCapture(metadata = {}) {
      return {
        schemaVersion: SCHEMA_VERSION,
        metadata: { ...metadata },
        limits: { maxBodyBytes, maxTotalBytes, maxRecords },
        storedBodyBytes: storedBytes,
        droppedRecords,
        persistenceFailures,
        complete: droppedRecords === 0 && persistenceFailures === 0 && records.every(record => record.replayable),
        records: records.slice().sort((a, b) => a.sequence - b.sequence).map(record => ({ ...record }))
      };
    }
  };
}

function createReplayFetch(capture, { allowIncomplete = false } = {}) {
  if (!capture || capture.schemaVersion !== SCHEMA_VERSION || !Array.isArray(capture.records)) {
    throw new Error('discovery-capture-schema-invalid');
  }
  if (!allowIncomplete && capture.complete !== true) throw new Error('discovery-capture-incomplete');
  const queues = new Map();
  const rateLimitedHosts = new Map();
  let consumedRecords = 0;
  for (const record of capture.records) {
    if (record?.status !== 429 || !record.url) continue;
    const retryAfter = record.headers?.['retry-after'];
    let retryAfterMs = Number(retryAfter) * 1000;
    if (!Number.isFinite(retryAfterMs) || retryAfterMs <= 0) {
      const retryAt = Date.parse(String(retryAfter || ''));
      const capturedAt = Date.parse(String(record.capturedAt || ''));
      retryAfterMs = Number.isFinite(retryAt) && Number.isFinite(capturedAt) ? Math.max(0, retryAt - capturedAt) : 0;
    }
    if (retryAfterMs > 0) {
      let providerReason = null;
      try {
        let body = Buffer.from(record.bodyBase64 || '', 'base64');
        if (record.bodyEncoding === 'gzip') body = zlib.gunzipSync(body, { maxOutputLength: record.bodyByteLength + 1 });
        const parsed = JSON.parse(body.toString('utf8'));
        providerReason = parsed?.error?.message || parsed?.message || parsed?.error || null;
      } catch {}
      rateLimitedHosts.set(new URL(record.url).hostname, {
        retryAfterMs,
        providerReason: providerReason ? String(providerReason).slice(0, 500) : null
      });
    }
  }
  for (const record of capture.records) {
    if (!record || typeof record.requestKey !== 'string' || record.requestKey !== requestKey({ method: record.method, url: record.url }, record.scope ?? null)) {
      throw new Error('discovery-capture-record-invalid');
    }
    if (!queues.has(record.requestKey)) queues.set(record.requestKey, []);
    queues.get(record.requestKey).push(record);
  }

  for (const queue of queues.values()) queue.sort((a, b) => a.sequence - b.sequence);

  const replayFetch = async function replayFetch(input, init = {}) {
    const request = requestDetails(input, init);
    const key = requestKey(request, captureScope.getStore());
    const queue = queues.get(key);
    if (!queue?.length) {
      const cooldown = rateLimitedHosts.get(new URL(request.url).hostname);
      if (cooldown) {
        const error = new Error('provider-cooldown-active');
        error.status = 429;
        error.retryAfterMs = cooldown.retryAfterMs;
        error.providerReason = cooldown.providerReason;
        throw error;
      }
      throw new Error('discovery-replay-unmatched-request:' + request.method + ':' + request.url);
    }
    const record = queue.shift();
    consumedRecords += 1;
    if (!record.replayable) throw new Error('discovery-replay-response-not-captured:' + (record.omissionReason || 'unknown'));
    if (record.error) {
      const error = new Error(record.error.message);
      error.name = record.error.name;
      throw error;
    }
    let storedBody;
    let bytes;
    try {
      const maxReplayBodyBytes = Number.isSafeInteger(capture.limits?.maxBodyBytes)
        ? capture.limits.maxBodyBytes
        : DEFAULT_MAX_BODY_BYTES;
      if (!Number.isSafeInteger(record.bodyByteLength) || record.bodyByteLength < 0 || record.bodyByteLength > maxReplayBodyBytes) {
        throw new Error('replay-body-limit-exceeded');
      }
      storedBody = Buffer.from(record.bodyBase64 || '', 'base64');
      if (record.storedBodyByteLength !== undefined && storedBody.length !== record.storedBodyByteLength) {
        throw new Error('stored-length-mismatch');
      }
      if (record.bodyEncoding === 'gzip') bytes = zlib.gunzipSync(storedBody, { maxOutputLength: record.bodyByteLength + 1 });
      else if (record.bodyEncoding === undefined || record.bodyEncoding === 'identity') bytes = storedBody;
      else throw new Error('unsupported-body-encoding');
    } catch {
      throw new Error('discovery-replay-integrity-check-failed');
    }
    if (bytes.length !== record.bodyByteLength || sha256(bytes) !== record.bodySha256) {
      throw new Error('discovery-replay-integrity-check-failed');
    }
    return responseAdapter(record, bytes);
  };
  // The replay fixture is authoritative for each request outcome. Do not let
  // live provider cooldown state suppress another captured scoped response.
  Object.defineProperty(replayFetch, 'isDiscoveryReplay', { value: true });
  replayFetch.replayReport = () => ({
    totalRecords: capture.records.length,
    consumedRecords,
    remainingRecords: [...queues.values()].reduce((sum, queue) => sum + queue.length, 0),
    complete: capture.complete === true
  });
  return replayFetch;
}

module.exports = { SCHEMA_VERSION, createRecordingFetch, createReplayFetch, withDiscoveryCaptureScope };
