'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyDiscoveryFailure } = require('../js/source-driven-intervention-discovery');

test('a short provider 429 remains retryable within its bounded Retry-After window', () => {
  const throttled = classifyDiscoveryFailure(Object.assign(new Error('upstream-http:429'), {
    status: 429,
    retryAfterMs: 2000,
    providerReason: 'Too many requests'
  }));
  assert.deepEqual(throttled, { class: 'rate-limited', stage: 'retrieval', terminal: false });
});

test('a long provider 429 cooldown is terminal for the current discovery pass', () => {
  const throttled = classifyDiscoveryFailure(Object.assign(new Error('upstream-http:429'), {
    status: 429,
    retryAfterMs: 120000
  }));
  assert.deepEqual(throttled, { class: 'rate-limited', stage: 'retrieval', terminal: true });
});

test('a provider cooldown marker is terminal without another network attempt', () => {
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
