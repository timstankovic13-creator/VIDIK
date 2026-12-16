'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { SCHEMA_VERSION } = require('../js/discovery-capture');

async function finalizeCaptureJournal({ journalPath, capturePath }) {
  try {
    await fs.access(capturePath);
    return { preservedCompleteCapture: true };
  } catch {}
  let journal;
  try {
    journal = await fs.readFile(journalPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { recoveredRecords: 0, captureAvailable: false };
    throw error;
  }
  const records = journal.split('\n').filter(Boolean).map(line => JSON.parse(line));
  const storedBodyBytes = records.reduce((total, record) => total + (record.storedBodyByteLength || 0), 0);
  const capture = {
    schemaVersion: SCHEMA_VERSION,
    metadata: { partial: true, recovery: 'per-response-journal', recoveredAt: new Date().toISOString() },
    limits: { maxBodyBytes: 16 * 1024 * 1024, maxTotalBytes: 128 * 1024 * 1024, maxRecords: 10000 },
    storedBodyBytes,
    droppedRecords: 0,
    persistenceFailures: 0,
    complete: false,
    records
  };
  await fs.mkdir(path.dirname(capturePath), { recursive: true });
  await fs.writeFile(capturePath, JSON.stringify(capture), { mode: 0o600 });
  return { recoveredRecords: records.length, storedBodyBytes, complete: false, captureAvailable: true };
}

if (require.main === module) {
  const journalPath = process.argv[2] || '/tmp/vidik-discovery-capture.jsonl';
  const capturePath = process.argv[3] || '/tmp/vidik-discovery-capture.json';
  finalizeCaptureJournal({ journalPath, capturePath })
    .then(result => console.log(JSON.stringify({ discoveryCaptureJournalRecovery: result })))
    .catch(error => { console.error(error.stack || error); process.exitCode = 1; });
}

module.exports = { finalizeCaptureJournal };
