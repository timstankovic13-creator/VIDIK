import test from 'node:test';
import assert from 'node:assert/strict';
import { probeOaiPmh } from './probe-oai-pmh.mjs';

const xml = (inner = '') => '<?xml version="1.0"?><OAI-PMH><responseDate>2027-01-01T00:00:00Z</responseDate><request>https://example.test/oai</request>' + inner + '</OAI-PMH>';
const response = (body, status = 200, contentType = 'application/xml') => new Response(body, { status, headers: { 'content-type': contentType } });

test('performs the three bounded metadata-only OAI-PMH probes in order', async () => {
  const calls = [];
  const result = await probeOaiPmh({
    endpoint: 'https://example.test/oai',
    fetchImpl: async url => {
      calls.push(new URL(url).searchParams.get('verb'));
      return response(xml('<Identify><repositoryName>Example</repositoryName></Identify>'));
    },
  });
  assert.deepEqual(calls, ['Identify', 'ListMetadataFormats', 'ListRecords']);
  assert.equal(result.passed, 3);
  assert.equal(result.results[2].ok, true);
});

test('stops after HTTP throttling and preserves Retry-After diagnostics', async () => {
  let calls = 0;
  const result = await probeOaiPmh({
    endpoint: 'https://example.test/oai',
    fetchImpl: async () => {
      calls++;
      return new Response('slow down', { status: 429, headers: { 'retry-after': '30', 'content-type': 'text/plain' } });
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.passed, 0);
  assert.match(result.results[0].error, /HTTP 429.*Retry-After=30/);
});

test('rejects redirects rather than following an unverified endpoint', async () => {
  const result = await probeOaiPmh({
    endpoint: 'https://example.test/oai',
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://other.test/oai' } }),
  });
  assert.match(result.results[0].error, /Redirect refused/);
});

test('rejects malformed OAI-PMH envelopes and OAI protocol errors', async () => {
  const malformed = await probeOaiPmh({ endpoint: 'https://example.test/oai', fetchImpl: async () => response('<html>not xml</html>') });
  assert.match(malformed.results[0].error, /not a recognizable/);
  const protocolError = await probeOaiPmh({
    endpoint: 'https://example.test/oai',
    fetchImpl: async () => response(xml('<error code="badVerb">unsupported</error>')),
  });
  assert.match(protocolError.results[0].error, /badVerb/);
});

test('requires an explicit HTTP(S) endpoint', async () => {
  await assert.rejects(() => probeOaiPmh({}), /explicit OAI-PMH endpoint/);
  await assert.rejects(() => probeOaiPmh({ endpoint: 'file:///tmp/oai' }), /HTTP\(S\)/);
});

test('enforces the response byte ceiling', async () => {
  const result = await probeOaiPmh({
    endpoint: 'https://example.test/oai',
    maxBytes: 40,
    fetchImpl: async () => response(xml('<Identify><repositoryName>Example</repositoryName></Identify>')),
  });
  assert.match(result.results[0].error, /exceeded byte limit/);
});

test('aborts a stalled request at the configured timeout', async () => {
  const result = await probeOaiPmh({
    endpoint: 'https://example.test/oai',
    timeoutMs: 10,
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    }),
  });
  assert.equal(result.completed, 1);
  assert.match(result.results[0].error, /timed out/);
});
