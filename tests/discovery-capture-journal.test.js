'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRecordingFetch } = require('../js/discovery-capture');
const { finalizeCaptureJournal } = require('../scripts/finalize-discovery-capture-journal');

function response(body) {
  const bytes = Buffer.from(body);
  return { status: 200, statusText: 'OK', headers: { get: () => null }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
}

test('an interrupted capture journal recovers every durable response as an explicitly incomplete fixture', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vidik-capture-journal-'));
  const journalPath = path.join(dir, 'capture.jsonl');
  const capturePath = path.join(dir, 'capture.json');
  let writes = Promise.resolve();
  const capture = createRecordingFetch({
    fetchImpl: async url => response(String(url)),
    onRecord: record => {
      writes = writes.then(() => fs.appendFile(journalPath, JSON.stringify(record) + '\\n'));
      return writes;
    }
  });
  await Promise.all([
    capture.fetchImpl('https://catalogue.example/a'),
    capture.fetchImpl('https://catalogue.example/b')
  ]);
  const recovered = await finalizeCaptureJournal({ journalPath, capturePath });
  assert.equal(recovered.recoveredRecords, 2);
  const fixture = JSON.parse(await fs.readFile(capturePath, 'utf8'));
  assert.equal(fixture.complete, false);
  assert.equal(fixture.records.length, 2);
  assert.ok(fixture.records.every(record => record.replayable));
  await fs.rm(dir, { recursive: true, force: true });
});
