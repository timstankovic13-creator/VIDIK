'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProviderRequestSlot } = require('../js/data-acquisition');

test('provider queue traces source attribution, release, and idempotent slot release', async () => {
  let now = 100;
  const events = [];
  const slot = createProviderRequestSlot({
    now: () => now,
    sleep: async ms => { now += ms; },
    intervalMs: 50,
    onEvent: event => events.push(event)
  });
  const source = { sourceId: 'fixture-provider', requestIntervalMs: 50 };
  const url = 'https://provider.example/api';
  const releaseA = await slot(source, url);
  releaseA();
  releaseA();
  const releaseB = await slot(source, url);
  releaseB();

  assert.deepEqual(events.filter(e => e.type === 'acquired').map(e => e.sourceId), ['fixture-provider', 'fixture-provider']);
  assert.deepEqual(events.filter(e => e.type === 'acquired').map(e => e.waitMs), [0, 50]);
  assert.equal(events.filter(e => e.type === 'released').length, 2);
  assert.ok(events.every(e => e.host === 'provider.example'));
});

test('aborted queued provider request is traced and does not block the next request', async () => {
  let now = 0;
  const events = [];
  const slot = createProviderRequestSlot({
    now: () => now,
    sleep: async ms => { now += ms; },
    intervalMs: 25,
    onEvent: event => events.push(event)
  });
  const source = { sourceId: 'slow-provider' };
  const url = 'https://slow.example/items';
  const releaseFirst = await slot(source, url);
  const controller = new AbortController();
  const cancelled = slot(source, url, controller.signal);
  const survivor = slot({ sourceId: 'survivor-provider' }, url);
  controller.abort(new Error('case-deadline'));
  await assert.rejects(cancelled, /case-deadline/);
  releaseFirst();
  const releaseSurvivor = await survivor;
  releaseSurvivor();

  assert.equal(events.filter(e => e.type === 'aborted' && e.sourceId === 'slow-provider').length, 1);
  assert.equal(events.filter(e => e.type === 'acquired' && e.sourceId === 'survivor-provider').length, 1);
  assert.equal(events.filter(e => e.type === 'released').length, 2);
});

test('provider cooldown drains queued requests immediately without blocking other hosts', async () => {
  const events = [];
  const slot = createProviderRequestSlot({ intervalMs: 0, onEvent: event => events.push(event) });
  const url = 'https://rate-limited.example/items';
  const releaseActive = await slot({ sourceId: 'crossref-active' }, url);
  const queuedController = new AbortController();
  const queued = slot({ sourceId: 'crossref-queued' }, url, queuedController.signal);
  const otherHost = slot({ sourceId: 'independent-provider' }, 'https://independent.example/items');
  const cooldownError = Object.assign(new Error('upstream-http:429'), { status: 429, retryAfterMs: 60000 });
  assert.equal(slot.cancelQueued('rate-limited.example', cooldownError), 1);
  await assert.rejects(queued, /upstream-http:429/);
  releaseActive();
  const releaseOther = await otherHost;
  releaseOther();
  assert.equal(events.filter(event => event.type === 'aborted' && event.providerCooldown).length, 1);
  assert.equal(events.filter(event => event.type === 'acquired' && event.host === 'rate-limited.example').length, 1);
  assert.equal(events.filter(event => event.type === 'acquired' && event.host === 'independent.example').length, 1);
});

test('provider queues are isolated by host and overlap policy is explicit', async () => {
  const events = [];
  const slot = createProviderRequestSlot({
    intervalMs: 0,
    overlapInFlightHosts: ['crossref.example'],
    onEvent: event => events.push(event)
  });
  const slowSource = { sourceId: 'slow' };
  const first = await slot(slowSource, 'https://serialized.example/a');
  const independent = await slot({ sourceId: 'fast' }, 'https://fast.example/b');
  independent();
  first();

  const overlapA = await slot({ sourceId: 'crossref-a' }, 'https://crossref.example/a');
  const overlapB = await slot({ sourceId: 'crossref-b' }, 'https://crossref.example/b');
  overlapA();
  overlapB();
  assert.equal(events.filter(e => e.type === 'acquired' && e.host === 'crossref.example').length, 2);
  assert.equal(events.filter(e => e.type === 'released' && e.host === 'crossref.example' && e.overlap).length, 2);
});
