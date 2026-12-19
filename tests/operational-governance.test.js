'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { spawn } = require('node:child_process');
const { createOperationalGovernanceStore, LOCK_STALE_MS } = require('../scripts/operational-governance');

function tempFile() { return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vidik-governance-')), 'governance.json'); }

test('review lifecycle schedules, becomes overdue, and completes', () => {
  const filePath = tempFile();
  const store = createOperationalGovernanceStore({ filePath });
  const review = store.scheduleReview({ decisionId: 'd-1', checkpoint: '6-month', decisionAt: '2026-01-01T00:00:00Z' });
  assert.equal(store.reviewStatus('d-1', '2026-08-01T00:00:00Z')[0].effectiveStatus, 'OVERDUE');
  assert.equal(store.completeReview(review.id, { finding: 'reviewed', reviewedAt: '2026-08-02T00:00:00Z' }).status, 'COMPLETED');
  assert.equal(store.reviewStatus('d-1', '2026-08-03T00:00:00Z')[0].effectiveStatus, 'COMPLETED');
});

test('recalibration requires explicit human decision state', () => {
  const filePath = tempFile();
  const store = createOperationalGovernanceStore({ filePath });
  const proposal = store.proposeRecalibration({ decisionId: 'd-2', parameterName: 'effect', proposedValue: 12 });
  assert.equal(proposal.status, 'PROPOSED');
  assert.equal(store.decideRecalibration(proposal.id, 'APPROVED', { decidedBy: 'reviewer', reason: 'validated' }).status, 'APPROVED');
  assert.throws(() => store.decideRecalibration(proposal.id, 'REJECTED'), /recalibration-already-decided/);
});

test('failure registry is persistent and tamper-evident', () => {
  const filePath = tempFile();
  const store = createOperationalGovernanceStore({ filePath });
  const failure = store.recordFailure({ code: 'SOURCE_STALE', description: 'source freshness exceeded', severity: 'high' });
  store.closeFailure(failure.id, 'source refreshed');
  assert.equal(store.snapshot().failures[0].status, 'CLOSED');
  const state = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  state.failures[0].description = 'tampered';
  fs.writeFileSync(filePath, JSON.stringify(state));
  assert.throws(() => store.verifyIntegrity(), /governance-store-integrity-mismatch/);
});


test('concurrent governance writers preserve every review', async () => {
  const filePath = tempFile();
  const script = `const { createOperationalGovernanceStore } = require(${JSON.stringify(path.resolve(__dirname, '../scripts/operational-governance'))});
const store = createOperationalGovernanceStore({ filePath: process.argv[1] });
store.scheduleReview({ decisionId: process.argv[2], checkpoint: '6-month', decisionAt: '2026-01-01T00:00:00.000Z' });`;
  const run = decisionId => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', script, filePath, decisionId], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`child-exit-${code}: ${stderr}`)));
  });
  await Promise.all([run('decision-concurrent-a'), run('decision-concurrent-b')]);
  const reviews = createOperationalGovernanceStore({ filePath }).snapshot().reviews;
  assert.equal(reviews.length, 2);
  assert.deepEqual(new Set(reviews.map(review => review.decisionId)), new Set(['decision-concurrent-a', 'decision-concurrent-b']));
});

test('stale governance locks are recovered without losing the store', () => {
  const filePath = tempFile();
  const store = createOperationalGovernanceStore({ filePath });
  const lockFile = `${filePath}.lock`;
  fs.writeFileSync(lockFile, JSON.stringify({ pid: 999999, acquiredAt: '2020-01-01T00:00:00.000Z' }));
  const old = new Date(Date.now() - LOCK_STALE_MS - 1000);
  fs.utimesSync(lockFile, old, old);
  const failure = store.recordFailure({ code: 'RECOVERED', description: 'write after stale lock' });
  assert.equal(failure.code, 'RECOVERED');
  assert.equal(store.snapshot().failures.length, 1);
  assert.equal(fs.existsSync(lockFile), false);
});
