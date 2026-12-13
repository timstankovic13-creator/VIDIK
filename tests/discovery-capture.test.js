'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SCHEMA_VERSION, createRecordingFetch, createReplayFetch } = require('../js/discovery-capture');

function response(status, body, headers = {}) {
  const bytes = Buffer.from(body);
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Too Many Requests',
    headers: { get: name => headers[String(name).toLowerCase()] ?? null },
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  };
}

test('recorded discovery responses replay byte-for-byte without contacting the provider', async () => {
  let liveCalls = 0;
  const capture = createRecordingFetch({
    fetchImpl: async () => {
      liveCalls += 1;
      return response(200, '{"results":[{"title":"Cooling centre program"}]}', { 'content-type': 'application/json', etag: 'v1' });
    },
    now: () => '2026-12-13T00:00:00.000Z'
  });
  const live = await capture.fetchImpl('https://catalogue.example/search?q=heat');
  assert.equal(await live.text(), '{"results":[{"title":"Cooling centre program"}]');
  const fixture = capture.exportCapture({ benchmark: '100-problem', commit: 'abc123' });
  assert.equal(fixture.schemaVersion, SCHEMA_VERSION);
  assert.equal(fixture.records.length, 1);
  assert.equal(fixture.records[0].replayable, true);

  const replay = createReplayFetch(fixture);
  const saved = await replay('https://catalogue.example/search?q=heat');
  assert.equal(await saved.text(), '{"results":[{"title":"Cooling centre program"}]');
  assert.equal(liveCalls, 1, 'replay must not call the live provider');
  await assert.rejects(replay('https://catalogue.example/search?q=heat'), /unmatched-request/);
});

test('capture redacts credential-like query parameters and preserves retry metadata', async () => {
  const capture = createRecordingFetch({
    fetchImpl: async () => response(429, '{"error":"quota"}', { 'content-type': 'application/json', 'retry-after': '60' })
  });
  await capture.fetchImpl('https://api.example/search?api_key=secret&q=heat');
  const fixture = capture.exportCapture();
  assert.equal(fixture.records[0].url.includes('secret'), false);
  assert.equal(fixture.records[0].headers['retry-after'], '60');
  const replay = createReplayFetch(fixture);
  const saved = await replay('https://api.example/search?api_key=another-secret&q=heat');
  assert.equal(saved.status, 429);
  assert.equal(saved.headers.get('retry-after'), '60');
});

test('capture enforces per-response and total byte budgets without pretending omissions are replayable', async () => {
  const capture = createRecordingFetch({
    fetchImpl: async () => response(200, '12345'),
    maxBodyBytes: 4,
    maxTotalBytes: 4
  });
  await capture.fetchImpl('https://catalogue.example/large');
  const fixture = capture.exportCapture();
  assert.equal(fixture.records[0].replayable, false);
  assert.equal(fixture.records[0].omissionReason, 'response-body-limit-exceeded');
  await assert.rejects(createReplayFetch(fixture)('https://catalogue.example/large'), /response-not-captured/);
});

test('replay rejects modified or corrupted response bytes', async () => {
  const capture = createRecordingFetch({ fetchImpl: async () => response(200, 'original') });
  await capture.fetchImpl('https://catalogue.example/item');
  const fixture = capture.exportCapture();
  fixture.records[0].bodyBase64 = Buffer.from('tampered').toString('base64');
  await assert.rejects(createReplayFetch(fixture)('https://catalogue.example/item'), /integrity-check-failed/);
});

test('recorded transport failures are replayed as failures', async () => {
  const capture = createRecordingFetch({ fetchImpl: async () => { throw new Error('socket reset'); } });
  await assert.rejects(capture.fetchImpl('https://catalogue.example/search'), /socket reset/);
  const replay = createReplayFetch(capture.exportCapture());
  await assert.rejects(replay('https://catalogue.example/search'), /socket reset/);
});
