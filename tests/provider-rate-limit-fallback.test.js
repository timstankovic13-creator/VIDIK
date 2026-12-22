'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyDiscoveryFailure } = require('../js/source-driven-intervention-discovery');

test('a provider 429 is terminal for that provider in the current discovery pass', () => {
  const shortCooldown = classifyDiscoveryFailure(Object.assign(new Error('upstream-http:429'), {
    status: 429,
    retryAfterMs: 15000
  }));
  assert.deepEqual(shortCooldown, { class: 'rate-limited', stage: 'retrieval', terminal: true });

  const longCooldown = classifyDiscoveryFailure(Object.assign(new Error('upstream-http:429'), {
    status: 429,
    retryAfterMs: 120000
  }));
  assert.equal(longCooldown.terminal, true);
});

test('a cooldown marker is terminal without another network attempt', () => {
  const cooldown = classifyDiscoveryFailure(Object.assign(new Error('provider-cooldown-active'), {
    status: 429,
    retryAfterMs: 120000
  }));
  assert.deepEqual(cooldown, { class: 'rate-limited', stage: 'provider-cooldown', terminal: true });
});

test('transient upstream 5xx failures remain retryable within the bounded source policy', () => {
  const upstream = classifyDiscoveryFailure(Object.assign(new Error('upstream-http:503'), { status: 503 }));
  assert.equal(upstream.class, 'upstream-5xx');
  assert.equal(upstream.terminal, false);
});
