'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const EvidenceDriven = require('../js/source-driven-evidence-discovery');
const SourceDriven = require('../js/source-driven-intervention-discovery');

function response(value) { const bytes = Buffer.from(JSON.stringify(value)); return { ok: true, status: 200, headers: { get: name => name === 'content-type' ? 'application/json' : null }, arrayBuffer: async () => bytes }; }

test('evidence discovery searches independent sources per candidate and imports no effects', async () => {
  const candidate = { id: 'candidate:1', name: 'community violence interruption', discoveryText: 'violence prevention', requiredEvidence: ['causal'] };
  const run = await EvidenceDriven.discoverCandidateEvidence({ problem: 'reduce violent crime', candidate, fetchImpl: async url => response(url.includes('openalex') ? { results: [{ id: 'W1', display_name: 'Study of violence interruption' }] } : url.includes('esummary') ? { result: { '12345': { uid: '12345', title: 'Violence interruption evaluation for violent crime' } } } : { esearchresult: { idlist: ['12345'] } }) });
  assert.equal(run.evidenceLeads.length, 2);
  assert.equal(run.evidenceComplete, true);
  assert.equal(run.recommendationEligible, false);
  assert.equal(run.effectsImported, false);
  assert.ok(run.discoveryHash);
});


test('evidence retrieval retries transient rate limits with bounded exponential backoff', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  let attempts = 0;
  const delays = [];
  const run = await EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 2,
    retryBaseDelayMs: 20,
    sleep: async ms => delays.push(ms),
    fetchImpl: async () => {
      attempts += 1;
      if (attempts < 3) return { ok: false, status: 429, headers: { get: () => null } };
      return response({ results: [] });
    }
  });
  assert.equal(run.retrieval.status, 200);
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [20, 40]);
});

test('evidence retrieval does not retry permanent client errors', async () => {
  const source = {
    sourceId: 'openalex-works',
    url: 'https://api.openalex.org/works',
    provider: 'OpenAlex',
    jurisdiction: 'international',
    domain: 'causal-evidence',
    tier: 'independent_causal_research'
  };
  let attempts = 0;
  await assert.rejects(EvidenceDriven.retrieveEvidenceWithRetry(source, {
    retryAttempts: 3,
    sleep: async () => assert.fail('permanent 400 must not sleep/retry'),
    fetchImpl: async () => {
      attempts += 1;
      return { ok: false, status: 400, headers: { get: () => null } };
    }
  }), /upstream-http:400/);
  assert.equal(attempts, 1);
});

test('arbitrary unmatched problems use broad intervention catalogue fallback and audit it', () => {
  const audit = SourceDriven.buildApplicabilityAudit({ problem: 'reduce asteroid impact risk', jurisdiction: 'CA' });
  assert.equal(audit.fallbackUsed, true);
  assert.equal(audit.decision, 'broad-fallback');
  assert.ok(audit.consideredCount > 0);
  assert.ok(SourceDriven.selectInterventionSources({ problem: 'reduce asteroid impact risk', jurisdiction: 'CA' }).length > 0);
});
