'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SCHEMA_VERSION, createRecordingFetch, createReplayFetch, withDiscoveryCaptureScope } = require('../js/discovery-capture');

function response(status, body, headers = {}) {
  const bytes = Buffer.from(body);
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Too Many Requests',
    headers: { get: name => headers[String(name).toLowerCase()] ?? null },
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    text: async () => bytes.toString('utf8'),
    json: async () => JSON.parse(bytes.toString('utf8'))
  };
}

test('capture invokes the durable journal callback once per completed response and reports persistence failures', async () => {
  const journal = [];
  const capture = createRecordingFetch({
    fetchImpl: async (_url, init = {}) => response(200, String(init.headers?.['x-sequence'] || 'ok')),
    onRecord: async record => { journal.push(record.sequence); }
  });
  await Promise.all([
    capture.fetchImpl('https://catalogue.example/a', { headers: { 'x-sequence': 'a' } }),
    capture.fetchImpl('https://catalogue.example/b', { headers: { 'x-sequence': 'b' } })
  ]);
  assert.deepEqual(journal.sort(), [1, 2]);
  assert.equal(capture.exportCapture().persistenceFailures, 0);
  assert.equal(capture.exportCapture().complete, true);

  const failedJournal = createRecordingFetch({
    fetchImpl: async () => response(200, 'still-live'),
    onRecord: async () => { throw new Error('disk-full'); }
  });
  assert.equal(await (await failedJournal.fetchImpl('https://catalogue.example/persist-failure')).text(), 'still-live');
  const failedFixture = failedJournal.exportCapture();
  assert.equal(failedFixture.persistenceFailures, 1);
  assert.equal(failedFixture.complete, false);
  assert.match(failedFixture.records[0].persistenceError, /disk-full/);
});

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
  assert.equal(await live.text(), '{"results":[{"title":"Cooling centre program"}]}');
  const fixture = capture.exportCapture({ benchmark: '100-problem', commit: 'abc123' });
  assert.equal(fixture.schemaVersion, SCHEMA_VERSION);
  assert.equal(fixture.complete, true);
  assert.equal(fixture.records.length, 1);
  assert.equal(fixture.records[0].replayable, true);

  const replay = createReplayFetch(fixture);
  const saved = await replay('https://catalogue.example/search?q=heat');
  assert.equal(await saved.text(), '{"results":[{"title":"Cooling centre program"}]}');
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

test('capture enforces byte budgets without changing the live response or claiming replayability', async () => {
  const capture = createRecordingFetch({
    fetchImpl: async () => response(200, '12345'),
    maxBodyBytes: 4,
    maxTotalBytes: 4
  });
  const live = await capture.fetchImpl('https://catalogue.example/large');
  assert.equal(await live.text(), '12345', 'capture limits must not alter live discovery responses');
  const fixture = capture.exportCapture();
  assert.equal(fixture.complete, false);
  assert.equal(fixture.records[0].replayable, false);
  assert.equal(fixture.records[0].omissionReason, 'response-body-limit-exceeded');
  assert.throws(() => createReplayFetch(fixture), /capture-incomplete/);
  await assert.rejects(createReplayFetch(fixture, { allowIncomplete: true })('https://catalogue.example/large'), /response-not-captured/);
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

test('relative redirect locations are retained safely and capture sequence stays unique', async () => {
  const capture = createRecordingFetch({
    fetchImpl: async () => response(302, '', { location: '/next?token=private' })
  });
  await Promise.all([
    capture.fetchImpl('https://catalogue.example/a'),
    capture.fetchImpl('https://catalogue.example/b')
  ]);
  const fixture = capture.exportCapture();
  assert.equal(fixture.records.length, 2);
  assert.equal(new Set(fixture.records.map(record => record.sequence)).size, 2);
  assert.ok(fixture.records.every(record => record.headers.location === 'https://catalogue.example/next?token=%5BREDACTED%5D'));
});


test('total capture budget and record-count limits fail closed without changing live requests', async () => {
  const budgeted = createRecordingFetch({
    fetchImpl: async () => response(200, '123'),
    maxBodyBytes: 10,
    maxTotalBytes: 4
  });
  const first = await budgeted.fetchImpl('https://catalogue.example/first');
  const second = await budgeted.fetchImpl('https://catalogue.example/second');
  assert.equal(await first.text(), '123');
  assert.equal(await second.text(), '123');
  const budgetFixture = budgeted.exportCapture();
  assert.equal(budgetFixture.records[0].replayable, true);
  assert.equal(budgetFixture.records[1].replayable, false);
  assert.equal(budgetFixture.records[1].omissionReason, 'capture-total-byte-budget-exceeded');

  const bounded = createRecordingFetch({
    fetchImpl: async () => response(200, 'still-live'),
    maxRecords: 1
  });
  await bounded.fetchImpl('https://catalogue.example/one');
  const unrecorded = await bounded.fetchImpl('https://catalogue.example/two');
  assert.equal(await unrecorded.text(), 'still-live');
  const boundedFixture = bounded.exportCapture();
  assert.equal(boundedFixture.droppedRecords, 1);
  assert.equal(boundedFixture.complete, false);
});

test('concurrent identical requests replay in invocation order, not response completion order', async () => {
  let invocation = 0;
  const capture = createRecordingFetch({
    fetchImpl: async () => {
      const current = ++invocation;
      await new Promise(resolve => setTimeout(resolve, current === 1 ? 10 : 0));
      return response(200, String(current));
    }
  });
  const [first, second] = await Promise.all([
    capture.fetchImpl('https://catalogue.example/same'),
    capture.fetchImpl('https://catalogue.example/same')
  ]);
  assert.equal(await first.text(), '1');
  assert.equal(await second.text(), '2');

  const fixture = capture.exportCapture();
  assert.deepEqual(fixture.records.map(record => record.sequence), [1, 2]);
  const replay = createReplayFetch(fixture);
  const [savedFirst, savedSecond] = await Promise.all([
    replay('https://catalogue.example/same'),
    replay('https://catalogue.example/same')
  ]);
  assert.equal(await savedFirst.text(), '1');
  assert.equal(await savedSecond.text(), '2');
  assert.equal(replay.replayReport().remainingRecords, 0);
});


test('scoped concurrent identical requests replay to their originating problem despite changed scheduling', async () => {
  let invocation = 0;
  const capture = createRecordingFetch({
    fetchImpl: async () => response(200, String.fromCharCode(65 + invocation++))
  });
  await Promise.all([
    withDiscoveryCaptureScope('problem-a', () => capture.fetchImpl('https://catalogue.example/shared')),
    withDiscoveryCaptureScope('problem-b', () => capture.fetchImpl('https://catalogue.example/shared'))
  ]);
  const fixture = capture.exportCapture();
  const replay = createReplayFetch(fixture);
  // Deliberately reverse the cross-problem invocation order from capture.
  const [forB, forA] = await Promise.all([
    withDiscoveryCaptureScope('problem-b', () => replay('https://catalogue.example/shared')),
    withDiscoveryCaptureScope('problem-a', () => replay('https://catalogue.example/shared'))
  ]);
  assert.equal(await forB.text(), 'B');
  assert.equal(await forA.text(), 'A');
  assert.equal(replay.replayReport().remainingRecords, 0);
});

test('candidate-scoped replay preserves distinct rate-limit and success responses across scheduling changes', async () => {
  const statuses = [429, 200];
  let invocation = 0;
  const capture = createRecordingFetch({
    fetchImpl: async () => {
      const status = statuses[invocation++];
      return response(status, status === 429 ? '{"error":"rate limited"}' : '{"results":[{"id":"candidate-evidence"}]}', {
        'content-type': 'application/json',
        ...(status === 429 ? { 'retry-after': '120' } : {})
      });
    }
  });

  await withDiscoveryCaptureScope('workspace|CA|reduce service delays|candidate|candidate-a', () =>
    capture.fetchImpl('https://catalogue.example/search?q=shared'));
  await withDiscoveryCaptureScope('workspace|CA|reduce service delays|candidate|candidate-b', () =>
    capture.fetchImpl('https://catalogue.example/search?q=shared'));

  const fixture = capture.exportCapture();
  const replay = createReplayFetch(fixture);
  const [candidateB, candidateA] = await Promise.all([
    withDiscoveryCaptureScope('workspace|CA|reduce service delays|candidate|candidate-b', () =>
      replay('https://catalogue.example/search?q=shared')),
    withDiscoveryCaptureScope('workspace|CA|reduce service delays|candidate|candidate-a', () =>
      replay('https://catalogue.example/search?q=shared'))
  ]);

  assert.equal(candidateA.status, 429);
  assert.equal(candidateA.headers.get('retry-after'), '120');
  assert.equal(await candidateA.text(), '{"error":"rate limited"}');
  assert.equal(candidateB.status, 200);
  assert.equal(await candidateB.text(), '{"results":[{"id":"candidate-evidence"}]}');
  assert.equal(replay.replayReport().remainingRecords, 0);
});

test('large repetitive response bodies are gzip-compressed and replay byte-for-byte', async () => {
  const original = Buffer.from(JSON.stringify({ results: Array.from({ length: 12000 }, (_, index) => ({
    id: index + 1,
    title: 'Community energy assistance program',
    description: 'A municipal service providing household energy support and home efficiency improvements.'
  })) }));
  const capture = createRecordingFetch({
    fetchImpl: async () => response(200, original),
    maxBodyBytes: original.length + 1,
    maxTotalBytes: original.length
  });
  const live = await capture.fetchImpl('https://catalogue.example/large-json');
  assert.deepEqual(Buffer.from(await live.arrayBuffer()), original);
  const fixture = capture.exportCapture();
  assert.equal(fixture.complete, true);
  assert.equal(fixture.records[0].bodyEncoding, 'gzip');
  assert.ok(fixture.storedBodyBytes < original.length / 10, 'fixture payload should be substantially smaller');
  const replay = createReplayFetch(fixture);
  const saved = await replay('https://catalogue.example/large-json');
  assert.deepEqual(Buffer.from(await saved.arrayBuffer()), original);
  assert.equal(replay.replayReport().remainingRecords, 0);
});

test('gzip corruption and unsupported capture encodings fail closed', async () => {
  const capture = createRecordingFetch({
    fetchImpl: async () => response(200, 'x'.repeat(5000))
  });
  await capture.fetchImpl('https://catalogue.example/compressed');
  const fixture = capture.exportCapture();
  assert.equal(fixture.records[0].bodyEncoding, 'gzip');
  fixture.records[0].bodyBase64 = Buffer.from('not-a-gzip-stream').toString('base64');
  await assert.rejects(createReplayFetch(fixture)('https://catalogue.example/compressed'), /integrity-check-failed/);

  const unsupported = capture.exportCapture();
  unsupported.records[0].bodyEncoding = 'br';
  await assert.rejects(createReplayFetch(unsupported)('https://catalogue.example/compressed'), /integrity-check-failed/);
});


test('legacy identity fixtures remain replayable and gzip expansion is bounded by declared limits', async () => {
  const capture = createRecordingFetch({ fetchImpl: async () => response(200, 'legacy-compatible') });
  await capture.fetchImpl('https://catalogue.example/legacy');
  const legacy = capture.exportCapture();
  delete legacy.records[0].bodyEncoding;
  delete legacy.records[0].storedBodyByteLength;
  const replay = createReplayFetch(legacy);
  assert.equal(await (await replay('https://catalogue.example/legacy')).text(), 'legacy-compatible');

  const compressedCapture = createRecordingFetch({ fetchImpl: async () => response(200, 'z'.repeat(8000)), maxBodyBytes: 9000 });
  await compressedCapture.fetchImpl('https://catalogue.example/bomb');
  const bounded = compressedCapture.exportCapture();
  bounded.records[0].bodyByteLength = 8000000;
  await assert.rejects(createReplayFetch(bounded)('https://catalogue.example/bomb'), /integrity-check-failed/);
});
